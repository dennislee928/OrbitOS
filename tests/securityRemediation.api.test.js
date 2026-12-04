/** @jest-environment node */
import { randomBytes } from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import jwt from 'jsonwebtoken';
import devPackages from '@/pages/api/packages/dev';
import download from '@/pages/api/files/download';
import { getGoogleCallbackUrl } from '@/lib/googleCallback';
import { generateToken, verifyToken } from '@/lib/auth';
import File from '@/models/File';

jest.mock('@/lib/mongodb', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@/models/User', () => ({
  __esModule: true,
  default: { findById: jest.fn() },
}));
jest.mock('@/models/File', () => ({
  __esModule: true,
  default: { findOne: jest.fn() },
}));

const User = jest.requireMock('@/models/User').default;
function response() {
  const res = {
    statusCode: 200,
    headers: {},
    setHeader: jest.fn((k, v) => {
      res.headers[k] = v;
    }),
  };
  res.status = jest.fn((code) => {
    res.statusCode = code;
    return res;
  });
  res.json = res.send = jest.fn((body) => {
    res.body = body;
    return res;
  });
  return res;
}
let address = 0;
const request = (query) => ({
  method: 'GET',
  query,
  headers: { host: 'localhost:3000' },
  socket: { remoteAddress: '127.0.0.1' },
});
const call = async (handler, req) => {
  const res = response();
  await handler(req, res);
  return res;
};

let root;
let savedEnv;
beforeEach(async () => {
  savedEnv = { ...process.env };
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'orbit-security-'));
  process.env.ORBIT_DEV_PACKAGES_ROOT = root;
  process.env.NODE_ENV = 'development';
  process.env.NEXT_PUBLIC_ENABLE_LOCAL_ADMIN = 'true';
  jest.clearAllMocks();
});
afterEach(async () => {
  process.env = savedEnv;
  await fs.rm(root, { recursive: true, force: true });
});

async function packageFolder(name = 'sample') {
  const folder = path.join(root, name);
  await fs.mkdir(folder);
  await fs.writeFile(
    path.join(folder, 'orbit.json'),
    JSON.stringify({ id: name }),
  );
  await fs.writeFile(
    path.join(folder, 'App.jsx'),
    'function App() { return null; }',
  );
  return folder;
}

describe('dev package boundary', () => {
  it('loads a package from the configured root', async () => {
    await packageFolder();
    expect(
      (await call(devPackages, request({ path: 'sample' }))).body.manifest.id,
    ).toBe('sample');
  });
  it.each([
    '../outside',
    '/etc',
    'sample/../outside',
    ['sample'],
    '..',
    'sample%2f..',
  ])('rejects an invalid directory: %s', async (value) => {
    expect((await call(devPackages, request({ path: value }))).statusCode).toBe(
      400,
    );
  });
  it('rejects directory symlinks that escape the configured root', async () => {
    await fs.symlink(os.tmpdir(), path.join(root, 'escape'));
    expect(
      (await call(devPackages, request({ path: 'escape' }))).statusCode,
    ).toBe(400);
  });
  it('rejects symlinked package files', async () => {
    const folder = await packageFolder();
    await fs.unlink(path.join(folder, 'App.jsx'));
    await fs.symlink(
      path.join(folder, 'orbit.json'),
      path.join(folder, 'App.jsx'),
    );
    expect(
      (await call(devPackages, request({ path: 'sample' }))).statusCode,
    ).toBe(400);
  });
  it('rejects oversized package files', async () => {
    const folder = await packageFolder();
    await fs.writeFile(
      path.join(folder, 'App.jsx'),
      Buffer.alloc(1024 * 1024 + 1),
    );
    expect(
      (await call(devPackages, request({ path: 'sample' }))).statusCode,
    ).toBe(400);
  });
  it('rejects production and forwarded requests', async () => {
    process.env.NODE_ENV = 'production';
    expect(
      (await call(devPackages, request({ path: 'sample' }))).statusCode,
    ).toBe(403);
    process.env.NODE_ENV = 'development';
    const req = request({ path: 'sample' });
    req.headers['x-forwarded-host'] = 'attacker.example';
    expect((await call(devPackages, req)).statusCode).toBe(403);
  });
  it('throttles reads before accessing files', async () => {
    const req = request({ path: 'sample' });
    req.socket.remoteAddress = `198.51.100.${++address}`;
    for (let i = 0; i < 20; i++) await call(devPackages, req);
    expect((await call(devPackages, req)).statusCode).toBe(429);
  });
});

describe('download authorization', () => {
  it('queries only files accessible to the session, without making HTTP requests', async () => {
    User.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: 'user-1', isActive: true }),
    });
    File.findOne.mockResolvedValue({ content: 'private text' });
    global.fetch = jest.fn();
    const req = request({ file: 'note.txt' });
    req.headers = { host: '169.254.169.254', 'x-forwarded-proto': 'http' };
    req.cookies = { token: generateToken('user-1') };
    const res = await call(download, req);
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('private text');
    expect(File.findOne).toHaveBeenCalledWith({
      name: 'note.txt',
      $or: [{ owner: 'user-1' }, { 'collaborators.user': 'user-1' }],
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('rejects unauthenticated downloads', async () => {
    expect(
      (await call(download, request({ file: 'private.txt' }))).statusCode,
    ).toBe(401);
    expect(File.findOne).not.toHaveBeenCalled();
  });
});

describe('trusted authentication configuration', () => {
  it('fails closed without a signing key', () => {
    delete process.env.JWT_SECRET;
    expect(() => generateToken('user-1')).toThrow(/JWT_SECRET/);
  });
  it('rejects tokens signed with another key', async () => {
    const token = jwt.sign({ userId: 'user-1' }, randomBytes(32));
    await expect(
      verifyToken({ headers: {}, cookies: { token } }),
    ).rejects.toThrow();
    expect(User.findById).not.toHaveBeenCalled();
  });
  it('uses only the configured OAuth callback in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.GOOGLE_REDIRECT_URI =
      'https://orbit.example/api/auth/google/callback';
    expect(getGoogleCallbackUrl()).toBe(process.env.GOOGLE_REDIRECT_URI);
    delete process.env.GOOGLE_REDIRECT_URI;
    expect(getGoogleCallbackUrl).toThrow();
  });
});
