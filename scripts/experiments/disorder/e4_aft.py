#!/usr/bin/env python3
"""Fold-only exponential AFT; stdin/stdout JSON, no writes and no test-fold tuning."""
# @zc-candidate disorder-hybrid-e0-e4
import importlib.util
import json
import math
import sys

import numpy as np
import scipy
from scipy.optimize import minimize

RIDGE = 1.0  # frozen before outer evaluation; intercept is unpenalized


def environment():
    names = ["numpy", "scipy", "sklearn", "pandas", "lifelines", "xgboost", "lightgbm", "ngboost", "statsmodels"]
    return {
        "python": sys.version.split()[0],
        "numpy": np.__version__,
        "scipy": scipy.__version__,
        "available": {name: bool(importlib.util.find_spec(name)) for name in names},
        "chosen": "exponential AFT, fixed L2=1, scipy L-BFGS-B; no GBDT/NGBoost run because their packages are absent",
    }


def matrix(rows, groups, mean, scale):
    output = []
    for row in rows:
        raw = np.array([math.log(max(1, row["n"])), row["dEff"] / row["duration"]], dtype=float)
        numeric = (raw - mean) / scale
        # Treatment coding uses only categories observed in this training fold.
        categorical = [1.0 if row["group"] == group else 0.0 for group in groups[1:]]
        output.append([1.0, *categorical, *numeric.tolist()])
    return np.asarray(output, dtype=float)


def fit_fold(fold):
    train = fold["train"]
    test = fold["test"]
    groups = sorted({row["group"] for row in train})
    raw = np.asarray([[math.log(max(1, row["n"])), row["dEff"] / row["duration"]] for row in train], dtype=float)
    mean = raw.mean(axis=0)
    scale = raw.std(axis=0)
    scale = np.where(scale > 1e-8, scale, 1.0)
    x = matrix(train, groups, mean, scale)
    n = np.asarray([row["n"] for row in train], dtype=float)
    y = np.asarray([row["y"] for row in train], dtype=float)
    d = np.asarray([row["dEff"] for row in train], dtype=float)

    def objective(beta):
        log_rate = np.clip(x @ beta, -30.0, 30.0)
        z = np.exp(log_rate) * d
        log_f = np.log(np.maximum(-np.expm1(-z), 1e-300))
        log_likelihood = np.sum(y * log_f - (n - y) * z)
        penalty = 0.5 * RIDGE * np.dot(beta[1:], beta[1:])
        return float(-log_likelihood + penalty)

    initial = np.zeros(x.shape[1], dtype=float)
    initial[0] = math.log(0.07)
    fit = minimize(objective, initial, method="L-BFGS-B", bounds=[(-12.0, 12.0)] * len(initial),
                   options={"maxiter": 500, "ftol": 1e-12, "gtol": 1e-8})
    test_x = matrix(test, groups, mean, scale)
    rates = np.exp(np.clip(test_x @ fit.x, -30.0, 30.0))
    return {
        "heldOut": fold["heldOut"],
        "success": bool(fit.success),
        "message": str(fit.message),
        "iterations": int(fit.nit),
        "objective": float(fit.fun),
        "coefficients": [float(v) for v in fit.x],
        "categories": groups,
        "featureMean": [float(v) for v in mean],
        "featureScale": [float(v) for v in scale],
        "ridge": RIDGE,
        "trainingRows": len(train),
        "predictions": [
            {"sample": row["sample"], "element": row["element"], "lambda": float(rate)}
            for row, rate in zip(test, rates)
        ],
    }


def main():
    payload = json.load(sys.stdin)
    output = {
        "schema": 1,
        "model": "aft-aggregate",
        "environment": environment(),
        "protocols": {
            protocol: [fit_fold(fold) for fold in folds]
            for protocol, folds in payload["protocols"].items()
        },
    }
    json.dump(output, sys.stdout, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
