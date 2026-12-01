import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { UPLOAD_DIR } from './db.js';

const IMAGE_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = IMAGE_TYPES[file.mimetype] || path.extname(file.originalname || '').toLowerCase() || '.bin';
    cb(null, `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}${ext}`);
  },
});

const filter = (req, file, cb) => {
  if (!IMAGE_TYPES[file.mimetype]) {
    return cb(new Error('Only PNG, JPEG, WebP or GIF images are allowed.'));
  }
  return cb(null, true);
};

export const uploadImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: filter,
}).single('file');

export const uploadAttachment = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: filter,
}).single('file');

export const publicUrl = (file) => (file ? `/uploads/${file.filename}` : null);
