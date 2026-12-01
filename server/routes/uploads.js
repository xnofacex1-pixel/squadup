import express from 'express';
import { uploadImage, uploadAttachment, publicUrl } from '../upload.js';
import { requireActive } from '../auth.js';

const router = express.Router();
router.use(requireActive);

function handle(handler) {
  return (req, res, next) =>
    handler(req, res, (err) => {
      if (err) return next(Object.assign(err, { status: 400 }));
      if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.' });
      return res.json({ ok: true, url: publicUrl(req.file) });
    });
}

router.post('/image', handle(uploadImage));
router.post('/attachment', handle(uploadAttachment));

export default router;
