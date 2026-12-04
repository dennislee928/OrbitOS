import fs from 'fs/promises';
import { constants } from 'fs';
import path from 'path';
import { isLocalAdminRequest } from '@/lib/auth';
import { withRateLimit } from '@/middleware/withRateLimit';

const MAX_PACKAGE_FILE_BYTES = 1024 * 1024;

async function readPackageFile(folder, name) {
  // Reject symlink files; cap reads even if a file grows after stat().
  const handle = await fs.open(
    path.join(folder, name),
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_PACKAGE_FILE_BYTES)
      throw new Error('Invalid package file');
    const buffer = Buffer.alloc(MAX_PACKAGE_FILE_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_PACKAGE_FILE_BYTES)
      throw new Error('Package file too large');
    return buffer.toString('utf8', 0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!isLocalAdminRequest(req)) {
    return res
      .status(403)
      .json({ error: 'Dev packages require local development admin mode' });
  }
  const folderName = req.query.path;
  if (
    typeof folderName !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(folderName)
  ) {
    return res.status(400).json({ error: 'Expected a package directory name' });
  }
  if (!process.env.ORBIT_DEV_PACKAGES_ROOT) {
    return res
      .status(503)
      .json({ error: 'ORBIT_DEV_PACKAGES_ROOT is required' });
  }
  try {
    const root = await fs.realpath(process.env.ORBIT_DEV_PACKAGES_ROOT);
    const folder = await fs.realpath(path.join(root, folderName));
    if (path.dirname(folder) !== root) {
      return res
        .status(400)
        .json({ error: 'Package must be inside the configured root' });
    }
    const manifest = JSON.parse(await readPackageFile(folder, 'orbit.json'));
    const code = await readPackageFile(folder, 'App.jsx');
    return res.status(200).json({ manifest, code, isDev: true });
  } catch {
    return res.status(400).json({ error: 'Unable to read package files' });
  }
}

export default withRateLimit(handler, {
  name: 'dev-packages',
  windowMs: 60 * 1000,
  max: 20,
  methods: ['GET'],
});
