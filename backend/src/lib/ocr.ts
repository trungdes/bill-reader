import { z } from "zod";

// What the OCR service returns (only the parts the backend uses). Every field is a suggestion
// and may be null; values are validated again before they are stored.
const ocrResponseSchema = z.object({
  fields: z.object({
    merchantName: z.string().nullable(),
    billDate: z.string().nullable(),
    totalAmount: z.string().nullable(),
    currency: z.string().nullable(),
  }),
  parseStatus: z.string(),
});

export type OcrResult = z.infer<typeof ocrResponseSchema>;

const TIMEOUT_MS = 60_000; // OCR takes about 5-11 s per receipt on a laptop CPU

// Returns null when the OCR service is down, slow, or answers with an error. The upload still
// succeeds in that case: the bill is saved as FAILED and the user fills in the fields by hand.
export async function runOcr(data: Buffer): Promise<OcrResult | null> {
  const baseUrl = process.env.OCR_SERVICE_URL ?? "http://localhost:8000";
  try {
    const response = await fetch(`${baseUrl}/ocr`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: new Uint8Array(data),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error(`OCR service answered ${response.status}`);
      return null;
    }
    return ocrResponseSchema.parse(await response.json());
  } catch (err) {
    console.error("OCR service call failed:", err);
    return null;
  }
}
