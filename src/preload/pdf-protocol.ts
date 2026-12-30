/** Messages between the main process and the hidden window that draws PDF pages. Types only. */
export interface PdfJob { job: string; data: Uint8Array; /** Page numbers to draw; null = only count them. */ pages: number[] | null; maxSide: number }
/** Sent with invoke: the next page is drawn only when this one has been stored. */
export interface PdfPage { job: string; page: number; image: Uint8Array; type: 'png' | 'jpeg'; text: string }
/** 'password' = protected; 'damaged' = not a PDF, or broken; 'page' = one page could not be drawn. */
export interface PdfDone { job: string; count: number; problem: 'password' | 'damaged' | null; /** Pages that could not be drawn. */ failed: number[] }
