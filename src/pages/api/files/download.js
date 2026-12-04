import dbConnect from '@/lib/mongodb';
import { verifyToken } from '@/lib/auth';
import { isAuthError } from '@/lib/authErrors';
import File from '@/models/File';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const filename = req.query.file;
  if (typeof filename !== 'string' || !filename || filename.length > 255) {
    return res.status(400).json({ error: 'Filename is required' });
  }
  try {
    await dbConnect();
    const user = await verifyToken(req);
    const file = await File.findOne({
      name: filename,
      $or: [{ owner: user._id }, { 'collaborators.user': user._id }],
    });
    if (!file) return res.status(404).json({ error: 'File not found' });
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`,
    );
    return res.status(200).send(file.content || '');
  } catch (error) {
    return res
      .status(isAuthError(error) ? 401 : 500)
      .json({ error: 'Failed to download file' });
  }
}
