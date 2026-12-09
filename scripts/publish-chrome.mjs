import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const required = ['CWS_CLIENT_ID', 'CWS_CLIENT_SECRET', 'CWS_REFRESH_TOKEN', 'CWS_PUBLISHER_ID', 'CWS_ITEM_ID'];
if (required.some((key) => !process.env[key])) throw new Error('Configure all Chrome Web Store publisher credentials first.');

const version = process.env.RELEASE_TAG?.slice(1);
if (!/^\d+(\.\d+){1,3}$/.test(version || '')) throw new Error('A version tag is required.');
const packageBytes = await readFile(`dist/throughline-${version}-chrome.zip`);
const { CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN, CWS_PUBLISHER_ID, CWS_ITEM_ID } = process.env;
const host = 'https://chromewebstore.googleapis.com';
const item = `publishers/${encodeURIComponent(CWS_PUBLISHER_ID)}/items/${encodeURIComponent(CWS_ITEM_ID)}`;

async function json(url, options, operation) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`${operation} returned HTTP ${response.status}. Check the publisher dashboard.`);
  return response.json();
}

const oauth = await json('https://oauth2.googleapis.com/token', {
  method: 'POST',
  body: new URLSearchParams({
    client_id: CWS_CLIENT_ID, client_secret: CWS_CLIENT_SECRET,
    refresh_token: CWS_REFRESH_TOKEN, grant_type: 'refresh_token'
  })
}, 'Chrome Web Store authentication');
if (!oauth.access_token) throw new Error('Google did not return an access token.');
const headers = { Authorization: `Bearer ${oauth.access_token}` };
const status = () => json(`${host}/v2/${item}:fetchStatus`, { headers }, 'Chrome Web Store status');
const current = await status();
const hasVersion = (itemStatus) => ['publishedItemRevisionStatus', 'submittedItemRevisionStatus']
  .some((key) => itemStatus[key]?.distributionChannels?.some((channel) => channel.crxVersion === version));

if (hasVersion(current)) {
  console.log(`Chrome Web Store already has version ${version}.`);
} else {
  const uploaded = await json(`${host}/upload/v2/${item}:upload`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/zip' }, body: packageBytes
  }, 'Chrome Web Store upload');
  let state = uploaded.uploadState;
  for (let attempt = 0; state === 'IN_PROGRESS' && attempt < 24; attempt++) {
    await wait(5000);
    state = (await status()).lastAsyncUploadState;
  }
  if (state !== 'SUCCEEDED') throw new Error('Chrome Web Store upload did not finish successfully. Check the publisher dashboard.');
  await json(`${host}/v2/${item}:publish`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}'
  }, 'Chrome Web Store submission');
  console.log(`Submitted Chrome ${version} for review and automatic publication on approval.`);
}
