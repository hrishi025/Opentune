import assert from 'node:assert/strict';
import test from 'node:test';
import { googleVideoTarget, youtubeTarget } from './proxy.js';

test('YouTube proxy is limited to player bootstrap and InnerTube paths over HTTPS', () => {
  assert.equal(youtubeTarget('https://music.youtube.com/youtubei/v1/search')?.pathname, '/youtubei/v1/search');
  assert.equal(youtubeTarget('https://www.youtube.com/sw.js_data')?.pathname, '/sw.js_data');
  assert.equal(youtubeTarget('http://music.youtube.com/youtubei/v1/search'), null);
  assert.equal(youtubeTarget('https://music.youtube.com.evil.example/youtubei/v1/search'), null);
  assert.equal(youtubeTarget('https://youtube.com/account'), null);
});

test('stream proxy accepts only HTTPS Google video hosts', () => {
  assert.equal(googleVideoTarget('https://rr1---sn.googlevideo.com/videoplayback')?.hostname, 'rr1---sn.googlevideo.com');
  assert.equal(googleVideoTarget('https://googlevideo.com/videoplayback')?.hostname, 'googlevideo.com');
  assert.equal(googleVideoTarget('http://rr1---sn.googlevideo.com/videoplayback'), null);
  assert.equal(googleVideoTarget('https://evilgooglevideo.com/videoplayback'), null);
  assert.equal(googleVideoTarget('https://rr1---sn.googlevideo.com.evil.example/videoplayback'), null);
});

test('YouTube TV sign-in endpoints are allowed only on www.youtube.com', () => {
  assert.equal(youtubeTarget('https://www.youtube.com/o/oauth2/device/code')?.pathname, '/o/oauth2/device/code');
  assert.equal(youtubeTarget('https://www.youtube.com/o/oauth2/token')?.pathname, '/o/oauth2/token');
  assert.equal(youtubeTarget('https://www.youtube.com/tv')?.pathname, '/tv');
  assert.equal(youtubeTarget('https://music.youtube.com/o/oauth2/token'), null);
  assert.equal(youtubeTarget('https://www.youtube.com/o/oauth2/other'), null);
});
