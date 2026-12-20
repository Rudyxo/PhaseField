// Shared, data-only types. Secrets and Gemini integration stay in extraction.ts.
export const MAX_AUDIO = 8 * 1024 * 1024
export const MAX_TEXT = 4000
export const MAX_SECONDS = 120
// Give the client time to upload the clip and receive the server's error.
export const EXTRACTION_MS = 75_000
export const CLIENT_MS = EXTRACTION_MS + 15_000
export const formats = ['audio/webm','audio/wav','audio/mp3','audio/mpeg','audio/aac','audio/mp4','audio/m4a','audio/ogg','audio/flac','audio/opus','audio/x-wav','audio/x-m4a']
export type Source = 'audio' | 'text' | 'sample'
export interface Evidence { evidence: string }
export interface Signal extends Evidence { detail: string }
export interface Item extends Evidence {
  name: string
  skuId: string | null
}
export interface VisitDraft {
  transcript:string
  discussion:string
  balanceEvidence?:string|null
  customer: (Evidence & {name:string; outletId:string|null}) | null
  // previousQuantity/previousEvidence describe a superseded instruction (e.g. 10 corrected to 8).
  orders:(Item & {quantity:number|null; unit:string|null; previousQuantity:number|null; previousEvidence:string|null})[]
  declined:Item[]
  // dateText is the spoken wording; date is resolved deterministically on the server (null if vague).
  commitments:(Evidence & {person:string|null; action:string; amount:number|null; date:string|null; dateText:string|null})[]
  nextActions:(Signal & {dateText:string|null; date?:string|null})[]
  competitorSignals:Signal[]
  stockOuts:Item[]
  questions:string[]
}
export interface DraftResult {
  draftId?:string
  source:Source
  model:string|null
  asOf:string
  draft:VisitDraft
}
