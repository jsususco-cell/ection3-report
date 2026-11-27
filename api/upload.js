// Issues short-lived upload tokens so the browser can send PDFs straight to
// private Vercel Blob storage. Files never pass through a function on the way in,
// so the function upload size limit does not apply.
import { handleUpload } from '@vercel/blob/client';

const MAX_BYTES = 100 * 1024 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const json = await handleUpload({
      request: req,
      body: req.body,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^section3\/[a-z0-9-]{8,64}\/(business|workers|hours)\.pdf$/.test(pathname)) {
          throw new Error('Upload path not allowed');
        }
        return {
          allowedContentTypes: ['application/pdf'],
          maximumSizeInBytes: MAX_BYTES,
          addRandomSuffix: true,
        };
      },
    });
    return res.status(200).json(json);
  } catch (e) {
    return res.status(400).json({ error: String(e.message || e) });
  }
}
