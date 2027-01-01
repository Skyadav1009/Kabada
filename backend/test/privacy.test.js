const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const account = require('../routes/account');
const containers = require('../routes/containers');
const Container = require('../models/Container');

// Set TEST_MONGO_URL to a disposable local MongoDB server.
test('workspace ownership survives saving, direct links, downloads and logout', {
  skip: !process.env.TEST_MONGO_URL
}, async t => {
  const dbName = 'dock_test_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(process.env.TEST_MONGO_URL, { dbName });
  const server = express().use(express.json()).use(account.identify)
    .use('/account', account.router).use('/containers', containers)
    .use('/github', account.signedIn, require('../routes/github')).listen(0, '127.0.0.1');
  t.after(async () => {
    server.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await once(server, 'listening');
  const request = async (path, status, token = '', body, access = '') => {
    const res = await fetch('http://127.0.0.1:' + server.address().port + path, {
      headers: { 'Content-Type': 'application/json', 'X-Workspace-Session': token, 'X-Container-Access': access },
      method: body ? 'POST' : 'GET', body: JSON.stringify(body)
    });
    assert.equal(res.status, status, path + ' returned ' + res.status);
    return res.status === 204 ? null : res.json();
  };
  const password = 'example passphrase';
  const signup = username => request('/account/signup', 200, '', { username, password });
  const alice = await signup('alice');
  const bob = await signup('bob');
  await request('/account/signup', 409, '', { username: 'ALICE', password });
  await request('/account/login', 401, '', { username: 'alice', password: 'wrong password' });
  await request('/github/import', 401, '', {});
  const data = { name: 'demo-private', githubInfo: { owner: 'demo', repo: 'private' }, passwordHash: password };
  const legacy = await Container.create(data);
  const item = await Container.create({ ...data, workspaceOwner: alice.account, isTemporary: true });
  await Container.create({ name: 'demo-shared', passwordHash: password });
  const path = '/containers/' + item.id;
  await request('/containers/' + legacy.id + '/info', 404, alice.token);
  await request(path + '/info', 401);
  await request(path + '/info', 404, bob.token);
  await request(path + '/verify', 404, bob.token, { password });
  await request(path + '/save', 401, bob.token, { password });
  await request(path, 401);
  await request(path, 200, alice.token);
  await request(path + '/verify', 200, alice.token, { password: '' });
  assert.deepEqual((await request('/account/workspaces', 200, bob.token)).items, []);
  assert.equal((await request('/account/workspaces', 200, alice.token)).items[0]._id, item.id);
  for (const route of ['/containers/recent', '/containers/search?q=demo']) {
    assert.deepEqual((await request(route, 200)).map(c => c.name), ['demo-shared']);
  }
  const saved = await request(path + '/save', 200, alice.token, { password });
  assert.deepEqual((await request('/containers/recent', 200)).map(c => c.name), ['demo-shared']);
  await request(path + '/verify', 404, bob.token, { password });
  await request(path + '/verify', 200, alice.token, { password });
  await request(path, 200, alice.token, undefined, saved.session.access);
  await request(path, 401, bob.token, undefined, saved.session.access);
  await request(path + '/files/download-all?ticket=' + saved.session.download, 401, bob.token);
  await request('/account/logout', 204, alice.token, {});
  await request('/account/workspaces', 401, alice.token);
  await request(path, 401, alice.token, undefined, saved.session.access);
  const login = await request('/account/login', 200, '', { username: 'alice', password });
  await request(path + '/info', 200, login.token);
});
