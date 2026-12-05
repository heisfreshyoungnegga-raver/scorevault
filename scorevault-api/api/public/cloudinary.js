// GET /api/public/cloudinary — deposit proof-upload config (inventory §1.1 #19).
// The frontend reads this before uploading a receipt: if configured it
// uploads direct to Cloudinary, else it falls back to ImgBB (whose key is
// hardcoded in the deployed bundle — a placeholder — see
// backend-progress.md). No Cloudinary account is configured for
// ScoreVault, so this returns configured:false. The later worker (or
// Prince, via the site-owner Cloudinary settings) can wire real values
// into settings keys cloudinary_cloud_name / cloudinary_upload_preset.
// NOTE: the right long-term fix is server-side proof upload; the
// client-side ImgBB fallback should not survive the rebuild.
'use strict';

const { ApiError, ok, handler, getSettings } = require('../_lib/db');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
  const s = await getSettings(['cloudinary_cloud_name', 'cloudinary_upload_preset']);
  const configured = !!(s.cloudinary_cloud_name && s.cloudinary_upload_preset);
  return ok(res, {
    configured,
    cloudName: s.cloudinary_cloud_name || null,
    uploadPreset: s.cloudinary_upload_preset || null,
  });
});
