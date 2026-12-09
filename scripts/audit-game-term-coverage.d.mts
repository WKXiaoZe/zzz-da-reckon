export interface GameTermFieldAudit {
  key: string
  typeKeys: string[]
  declarations: string[]
  writeCount: number
  consumeCount: number
  writeFiles: string[]
  consumeFiles: string[]
  dataEvidence: string[]
  registeredInGame: boolean
  registeredInStructure: boolean
  registration: { key: string; kind: string; detail: string; line: number }[]
}
export declare const REQUIRED_ANCHORS: readonly string[]
export declare function auditGameTermCoverage(root: string): {
  summary: Record<string, number> & {
    pendingReview: number
    templateCandidates: number
    userSemanticVerified: number
    templateUserVerified: number
    nonTemplateUserVerified: number
    resolvedClassifications: number
  }
  fields: GameTermFieldAudit[]
  aliases: Record<string, string>
  missingAnchors: string[]
  missingRegistrations: string[]
  invalidRegistrations: { key: string; line: number; problems: string[] }[]
  whitelistRowMismatch: { key: string; reason: string }[]
  damageGameLinkMissing: string[]
  gameReverseLinkMissing: string[]
  gameTermMissing: string[]
  pendingReviewKeys: string[]
  promotionBlocked: boolean
  forbiddenRegisteredKeys: string[]
}
