import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveListenPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const p = Number(args[i + 1]);
      if (Number.isInteger(p) && p > 0) return p;
    } else if (arg.startsWith('--port=')) {
      const p = Number(arg.slice(7));
      if (Number.isInteger(p) && p > 0) return p;
    }
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0) return envPort;
  const envDefault = Number(process.env.DEFAULT_APP_PORT);
  return Number.isInteger(envDefault) && envDefault > 0 ? envDefault : 3000;
}

const PORT = resolveListenPort();

function computeHashForPaths(relPaths: string[]): string {
  const hash = crypto.createHash('sha256');
  const walk = (targetPath: string) => {
    if (!fs.existsSync(targetPath)) return;
    const stat = fs.statSync(targetPath);
    if (stat.isFile()) {
      hash.update(path.relative(__dirname, targetPath).replace(/\\/g, '/'));
      hash.update(fs.readFileSync(targetPath));
      return;
    }
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(targetPath).sort()) {
        if (entry === 'node_modules' || entry === 'dist' || entry === '.git') continue;
        walk(path.join(targetPath, entry));
      }
    }
  };
  for (const rel of relPaths) walk(path.join(__dirname, rel));
  return hash.digest('hex').slice(0, 12);
}

const APP_CLIENT_HASH = computeHashForPaths(['index.html', 'package.json', 'vite.config.ts', 'metadata.json', 'src', 'public']);
const serverFilePath = path.join(__dirname, 'server.ts');
const APP_SOURCE_HASH = crypto
  .createHash('sha256')
  .update(APP_CLIENT_HASH)
  .update(fs.existsSync(serverFilePath) ? fs.readFileSync(serverFilePath) : '')
  .digest('hex')
  .slice(0, 12);
const APP_DISPLAY_VERSION = '2.1.0';
const APP_BUILD_ID = `${APP_DISPLAY_VERSION}#${APP_SOURCE_HASH}`;

const APP_RELEASE_NOTES = {
  bn: [
    '১০০% ক্লাউড ডেটা সুরক্ষা — কোড আপডেট বা সার্ভার রিস্টার্ট হলেও কাস্টমার, দোকানদার ও App Owner-এর কোনো ডেটা বা সেটিংস হারাবে না।',
    'Flipkart-স্টাইল স্মার্ট সার্চ, প্রাইস সর্টিং, প্রোডাক্ট ডিটেইল ভিউ, ক্রেতা রেটিং/রিভিউ এবং কুপন ডিসকাউন্ট।',
    '১-ট্যাপ Google লগইন ও স্থায়ী ঠিকানা সেভ — ১ বছর পরেও নিজের অ্যাকাউন্ট ও অর্ডার হিস্ট্রি পাবেন।',
    'দ্রুততর পারফরম্যান্স, ডার্ক/লাইট মোড এবং অফলাইন PWA অভিজ্ঞতা।',
  ],
  en: [
    '100% Permanent Cloud Persistence — Customer accounts, shop settings, orders, and App Owner configs never revert or vanish across updates.',
    'Flipkart-grade search, price sorting, product detail modal, verified buyer ratings/reviews, and shop promo coupons.',
    '1-Tap Google Sign-In with saved delivery profile — return even 1 year later straight to your account and order history.',
    'Faster mobile navigation, dark/light theme parity, and seamless PWA updates.',
  ],
  hi: [
    '100% स्थायी क्लाउड सुरक्षा — कोड अपडेट या रीस्टार्ट पर भी ग्राहक, दुकानदार और App Owner का कोई डेटा नहीं खोएगा।',
    'Flipkart-स्टाइल सर्च, प्राइस सॉर्टिंग, प्रोडक्ट डिटेल पेज, वेरीफाइड रेटिंग/रिव्यू और कूपन डिस्काउंट।',
    '1-टैप Google लॉगिन — 1 साल बाद भी आपका अकाउंट, पता और ऑर्डर हिस्ट्री सुरक्षित रहेगी।',
    'तेज़ परफॉर्मेंस, डार्क/लाइट थीम और स्मूद PWA अपडेट सिस्टम।',
  ],
};

const app = express();
app.use(express.json({ limit: '4mb' }));

function setNoStore(res: Response) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

app.get(['/healthz', '/api/health'], (_req, res) => {
  setNoStore(res);
  res.status(200).json({ ok: true, version: APP_DISPLAY_VERSION, buildId: APP_BUILD_ID });
});

app.get('/api/version', (_req, res) => {
  setNoStore(res);
  res.json({
    appVersion: APP_DISPLAY_VERSION,
    appBuildId: APP_BUILD_ID,
    appClientHash: APP_CLIENT_HASH,
    releaseNotes: APP_RELEASE_NOTES,
  });
});

app.get('/api/config', (_req, res) => {
  setNoStore(res);
  res.json({
    appVersion: APP_DISPLAY_VERSION,
    appBuildId: APP_BUILD_ID,
    appClientHash: APP_CLIENT_HASH,
    releaseNotes: APP_RELEASE_NOTES,
  });
});

// Stateless Reverse Geocoding API (Google Maps REST -> OSM Nominatim -> Wikipedia -> India Post)
const indiaPostCache = new Map<string, Array<{ Name?: string; BranchType?: string }>>();

function sanitizePin(val: unknown): string {
  return String(val || '').replace(/\D/g, '').slice(0, 6);
}

function isAdminNoise(val: string): boolean {
  return /\b(block|tehsil|taluk|sub-district|subdivision|district|mandal|circle|c\.d\.|community development)\b/i.test(
    val
  );
}

function isNonSettlementPlaceTitle(title: string): boolean {
  return /\b(school|college|university|academy|institute|temple|mosque|masjid|church|hospital|clinic|station|junction|halt|railway|airport|highway|road|street|bridge|stadium|park|ground|battle|election|district|subdivision|block|tehsil|taluk)\b/i.test(
    title
  );
}

async function lookupNearestExactPlace(lat: number, lng: number): Promise<string> {
  try {
    const r = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${encodeURIComponent(
        lat.toString()
      )}|${encodeURIComponent(lng.toString())}&gsradius=2500&gslimit=8&format=json`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (!r.ok) return '';
    const d: any = await r.json();
    const items: Array<{ title?: string; dist?: number }> = d?.query?.geosearch || [];
    const best = items
      .filter((it) => {
        const title = (it.title || '').trim();
        return title.length >= 2 && !isAdminNoise(title) && !isNonSettlementPlaceTitle(title);
      })
      .sort((a, b) => (a.dist ?? 9999) - (b.dist ?? 9999))[0];
    return best?.title ? best.title.replace(/\s*\([^)]*\)\s*/g, '').trim() : '';
  } catch {
    return '';
  }
}

function cleanPostOfficeName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\b(S\.O|B\.O|H\.O)\b/gi, '').replace(/\s+/g, ' ').trim();
}

async function lookupIndiaPostArea(pinCode: string, displayText = ''): Promise<string> {
  if (!pinCode || pinCode.length !== 6) return '';
  let offices = indiaPostCache.get(pinCode);
  if (!offices) {
    try {
      const r = await fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(pinCode)}`, {
        signal: AbortSignal.timeout(3500),
      });
      if (r.ok) {
        const payload: any = await r.json();
        if (Array.isArray(payload) && payload[0]?.Status === 'Success' && Array.isArray(payload[0].PostOffice)) {
          offices = payload[0].PostOffice;
          indiaPostCache.set(pinCode, offices!);
        }
      }
    } catch {
      // ignore timeout
    }
  }
  if (!offices || offices.length === 0) return '';
  const lowerDisplay = displayText.toLowerCase();
  if (lowerDisplay) {
    const mentioned = offices.find((o) => {
      const n = cleanPostOfficeName(o.Name || '').toLowerCase();
      return n.length >= 3 && lowerDisplay.includes(n);
    });
    if (mentioned?.Name) return cleanPostOfficeName(mentioned.Name);
  }
  const subOrHead =
    offices.find((o) => /sub post office|head post office/i.test(o.BranchType || '')) || offices[0];
  return subOrHead?.Name ? cleanPostOfficeName(subOrHead.Name) : '';
}

app.get('/api/geocode/reverse', async (req: Request, res: Response) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const preferredPin = sanitizePin(typeof req.query.preferredPin === 'string' ? req.query.preferredPin : '');
  const preferredArea = typeof req.query.preferredArea === 'string' ? req.query.preferredArea.trim() : '';

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Valid lat and lng parameters are required.' });
    return;
  }

  const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (mapsKey) {
    try {
      const gmpUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(
        lat.toString()
      )},${encodeURIComponent(lng.toString())}&key=${encodeURIComponent(mapsKey)}&region=in&language=en`;
      const gmpRes = await fetch(gmpUrl, { signal: AbortSignal.timeout(5000) });
      if (gmpRes.ok) {
        const gmpData: any = await gmpRes.json();
        if (gmpData.status === 'OK' && Array.isArray(gmpData.results) && gmpData.results.length > 0) {
          let pinCode = '';
          let sublocality2 = '';
          let sublocality1 = '';
          let locality = '';
          let village = '';
          let district = '';

          for (const result of gmpData.results) {
            for (const c of result.address_components || []) {
              const types = c.types || [];
              const val = String(c.long_name || '').trim();
              if (!val) continue;
              if (!pinCode && types.includes('postal_code')) {
                const digits = val.replace(/\D/g, '').slice(0, 6);
                if (digits.length === 6) pinCode = digits;
              }
              if (!sublocality2 && (types.includes('sublocality_level_2') || types.includes('neighborhood'))) {
                sublocality2 = val;
              }
              if (!sublocality1 && (types.includes('sublocality_level_1') || types.includes('sublocality'))) {
                sublocality1 = val;
              }
              if (!locality && types.includes('locality')) locality = val;
              if (!village && types.includes('administrative_area_level_4')) village = val;
              if (!district && (types.includes('administrative_area_level_3') || types.includes('administrative_area_level_2'))) {
                district = val;
              }
            }
            if (pinCode && (sublocality1 || locality)) break;
          }

          const specific = sublocality2 || sublocality1 || locality || village;
          const broader = locality || district;
          let areaName = '';
          if (preferredArea && !isAdminNoise(preferredArea)) {
            areaName = preferredArea;
          } else if (specific && broader && !specific.toLowerCase().includes(broader.toLowerCase())) {
            areaName = `${specific}, ${broader}`;
          } else {
            areaName = specific || broader || 'Current Location';
          }
          if (!pinCode && preferredPin.length === 6) pinCode = preferredPin;

          res.json({
            ok: true,
            pinCode: pinCode || '',
            areaName,
            fullAddress: gmpData.results[0]?.formatted_address || `${areaName}${pinCode ? `, ${pinCode}` : ''}`,
            lat,
            lng,
          });
          return;
        }
      }
    } catch {
      // fallback to Nominatim
    }
  }

  try {
    const geoUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(
      lat.toString()
    )}&lon=${encodeURIComponent(lng.toString())}&zoom=18&addressdetails=1`;
    const response = await fetch(geoUrl, {
      headers: {
        'User-Agent': 'AcartsApp/2.0 (https://acarts.local; contact@acarts.local)',
        Accept: 'application/json',
        'Accept-Language': 'en',
      },
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) throw new Error(`Geocoding error ${response.status}`);
    const data: any = await response.json();
    const addr = data.address || {};
    let pinCode = sanitizePin(addr.postcode || '');
    if (!pinCode && data.display_name) {
      const match = data.display_name.match(/\b\d{6}\b/);
      if (match) pinCode = match[0];
    }
    if (!pinCode && preferredPin.length === 6) pinCode = preferredPin;

    const specificCandidates = [
      addr.village,
      addr.hamlet,
      addr.locality,
      addr.suburb,
      addr.quarter,
      addr.neighbourhood,
      addr.residential,
      addr.town,
    ];
    const specificLocality =
      specificCandidates.find((v) => typeof v === 'string' && !isAdminNoise(v))?.trim() || '';
    const cleanTown = typeof addr.town === 'string' && !isAdminNoise(addr.town) ? addr.town.trim() : '';
    const cleanCity = typeof addr.city === 'string' && !isAdminNoise(addr.city) ? addr.city.trim() : '';
    const cityOrTown = cleanCity || cleanTown;

    let areaName = '';
    if (preferredArea && !isAdminNoise(preferredArea) && !/\+/.test(preferredArea)) {
      areaName = preferredArea;
    } else if (specificLocality && cityOrTown && !specificLocality.toLowerCase().includes(cityOrTown.toLowerCase())) {
      areaName = `${specificLocality}, ${cityOrTown}`;
    } else if (specificLocality) {
      areaName = specificLocality;
    } else if (cityOrTown) {
      areaName = cityOrTown;
    }

    if (!areaName) {
      const [nearestPlace, indiaPostName] = await Promise.all([
        lookupNearestExactPlace(lat, lng),
        pinCode.length === 6 ? lookupIndiaPostArea(pinCode, data.display_name || '') : Promise.resolve(''),
      ]);
      areaName = nearestPlace || indiaPostName || (pinCode ? `PIN ${pinCode}` : 'Current Location');
    }

    res.json({
      ok: true,
      pinCode,
      areaName,
      fullAddress: data.display_name || `${areaName}${pinCode ? `, ${pinCode}` : ''}`,
      lat,
      lng,
    });
  } catch (err: any) {
    res.status(502).json({ error: err?.message || 'Reverse geocoding failed.' });
  }
});

// Stateless Razorpay Credential Verification & Server Order Creation
async function verifyRazorpayPair(
  keyId: string,
  keySecret: string
): Promise<{ valid: boolean; status: number; error?: string }> {
  try {
    const authHeader = Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders?count=1', {
      method: 'GET',
      headers: { Authorization: `Basic ${authHeader}` },
      signal: AbortSignal.timeout(8000),
    });
    if (rzpRes.ok) return { valid: true, status: rzpRes.status };
    const errJson: any = await rzpRes.json().catch(() => null);
    const rawMsg = errJson?.error?.description || errJson?.error?.reason || `Razorpay HTTP ${rzpRes.status}`;
    return {
      valid: false,
      status: rzpRes.status,
      error:
        rzpRes.status === 401
          ? `Authentication failed (401): Key Secret does not match Key ID "${keyId}".`
          : String(rawMsg),
    };
  } catch (err: any) {
    return { valid: false, status: 0, error: err?.message || 'Unable to reach Razorpay servers.' };
  }
}

app.post('/api/payments/razorpay/test-credentials', async (req: Request, res: Response) => {
  const keyId = typeof req.body?.keyId === 'string' ? req.body.keyId.trim() : '';
  let keySecret = typeof req.body?.keySecret === 'string' ? req.body.keySecret.trim() : '';
  if (!keySecret && keyId === (process.env.RAZORPAY_KEY_ID || 'rzp_test_U3cadN4KfINFOQ')) {
    keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  }

  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId)) {
    res.status(400).json({ error: 'Invalid Razorpay Key ID format. Must start with rzp_test_ or rzp_live_.' });
    return;
  }

  let verified = false;
  let methods = { upi: false, gpay: false, card: false, netbanking: false };

  if (keySecret) {
    const check = await verifyRazorpayPair(keyId, keySecret);
    if (!check.valid) {
      res.status(400).json({ error: check.error || 'Razorpay Key ID & Key Secret verification failed.' });
      return;
    }
    verified = true;
  }

  try {
    const mRes = await fetch(`https://api.razorpay.com/v1/methods?key_id=${encodeURIComponent(keyId)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (mRes.ok) {
      const mData: any = await mRes.json();
      verified = true;
      methods = {
        upi: Boolean(mData?.upi),
        gpay: Boolean(mData?.gpay),
        card: Boolean(mData?.card),
        netbanking: Boolean(mData?.netbanking),
      };
    }
  } catch {
    // ignore
  }

  if (!verified) {
    res.status(400).json({ error: 'Could not verify Razorpay Key ID.' });
    return;
  }

  res.json({
    ok: true,
    mode: keyId.startsWith('rzp_live_') ? 'live' : 'test',
    methods,
  });
});

app.post('/api/payments/razorpay/create-order', async (req: Request, res: Response) => {
  const keyId = typeof req.body?.keyId === 'string' ? req.body.keyId.trim() : '';
  let keySecret = typeof req.body?.keySecret === 'string' ? req.body.keySecret.trim() : '';
  const amountRupees = Number(req.body?.amountRupees || 0);
  const receipt =
    typeof req.body?.receipt === 'string' && req.body.receipt.trim()
      ? req.body.receipt.trim().slice(0, 40)
      : `mc_${Date.now()}`;

  if (!Number.isFinite(amountRupees) || amountRupees < 1) {
    res.status(400).json({ error: 'Amount must be at least ₹1.' });
    return;
  }

  const effectiveKeyId = keyId || String(process.env.RAZORPAY_KEY_ID || 'rzp_test_U3cadN4KfINFOQ').trim();
  if (!keySecret && effectiveKeyId === String(process.env.RAZORPAY_KEY_ID || 'rzp_test_U3cadN4KfINFOQ').trim()) {
    keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  }

  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(effectiveKeyId)) {
    res.status(400).json({ error: 'Valid Razorpay Key ID is not configured.' });
    return;
  }

  if (!keySecret) {
    res.json({ orderId: null, keyId: effectiveKeyId, signatureMode: 'client_only' });
    return;
  }

  try {
    const authHeader = Buffer.from(`${effectiveKeyId}:${keySecret}`, 'utf8').toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(amountRupees * 100),
        currency: 'INR',
        receipt,
        payment_capture: 1,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!rzpRes.ok) {
      const errJson: any = await rzpRes.json().catch(() => null);
      const rzpDesc = errJson?.error?.description || errJson?.error?.reason || `HTTP ${rzpRes.status}`;
      if (effectiveKeyId.startsWith('rzp_live_') || rzpRes.status === 401 || rzpRes.status === 400) {
        res.status(400).json({ error: `Razorpay Order Error (${rzpDesc}).` });
        return;
      }
      res.json({ orderId: null, keyId: effectiveKeyId, signatureMode: 'client_only' });
      return;
    }

    const orderData: any = await rzpRes.json();
    res.json({
      orderId: typeof orderData?.id === 'string' ? orderData.id : null,
      keyId: effectiveKeyId,
      signatureMode: typeof orderData?.id === 'string' ? 'verified' : 'client_only',
    });
  } catch {
    if (effectiveKeyId.startsWith('rzp_live_')) {
      res.status(502).json({ error: 'Unable to reach Razorpay API for Live Order.' });
      return;
    }
    res.json({ orderId: null, keyId: effectiveKeyId, signatureMode: 'client_only' });
  }
});

// Vite / Static Serving
async function startServer() {
  const httpServer = http.createServer(app);
  let viteServer: { close: () => Promise<void> } | null = null;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            base.startsWith('workbox-')
          ) {
            setNoStore(res);
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      setNoStore(res);
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'acarts-disable-hmr-ws-client',
          apply: 'serve',
          enforce: 'post',
          transform(code, id) {
            if (
              id.includes('vite/dist/client/client.mjs') ||
              id.includes('vite\\dist\\client\\client.mjs') ||
              id.endsWith('/@vite/client')
            ) {
              return code.replace(
                /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                'const transport = { async connect() {}, async disconnect() {}, async send() {}, async invoke() {} };'
              );
            }
          },
        },
      ],
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: false,
        hmr: false,
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  }

  let listenRetries = 0;
  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE' && listenRetries < 25) {
      listenRetries += 1;
      setTimeout(() => {
        httpServer.listen(PORT, '0.0.0.0');
      }, 400);
      return;
    }
    console.error('Server listen error:', err);
    process.exit(1);
  });

  const shutdown = async () => {
    try {
      httpServer.closeIdleConnections?.();
      httpServer.closeAllConnections?.();
    } catch {
      // ignore
    }
    try {
      await viteServer?.close();
    } catch {
      // ignore
    }
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };

  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection in Acarts server:', reason);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Acarts server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Acarts server:', err);
  process.exit(1);
});
