import { getGoogleCallbackUrl } from '@/lib/googleCallback';
// src/pages/api/auth/google/login.js

import { OAuth2Client } from 'google-auth-library';

export default function handler(req, res) {
  const oauth2Client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    getGoogleCallbackUrl(),
  );
  const scopes = [
    'https://www.googleapis.com/auth/drive.appdata',
    'https://www.googleapis.com/auth/userinfo.email',
  ];

  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: scopes,
  });

  res.redirect(url);
}
