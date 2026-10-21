import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForWalletConnect } from '../src/lib/walletconnect-session.ts';

const address = '0x1234567890123456789012345678901234567890';
function mockModal() {
  const accounts = new Set();
  const states = new Set();
  return {
    connected: false, address: undefined, opens: 0, closes: 0,
    getIsConnectedState() { return this.connected; },
    getAddress() { return this.address; },
    subscribeAccount(callback) { accounts.add(callback); return () => accounts.delete(callback); },
    subscribeState(callback) { states.add(callback); return () => states.delete(callback); },
    async open() { this.opens++; this.state(true); },
    async close() { this.closes++; this.state(false); },
    state(open) { for (const callback of states) callback({ open }); },
    connect(value = address) { this.connected = true; this.address = value; for (const callback of accounts) callback(); },
    subscriptions() { return accounts.size + states.size; },
  };
}

test('only an approved, valid EVM account completes WalletConnect', async () => {
  const modal = mockModal();
  const pending = waitForWalletConnect(modal, 2000);
  assert.equal(modal.opens, 1);
  modal.connect();
  assert.equal(await pending, address);
  assert.equal(modal.subscriptions(), 0);
});

test('closing the chooser cancels and allows a fresh retry', async () => {
  const modal = mockModal();
  const cancelled = assert.rejects(waitForWalletConnect(modal, 2000), error => error.code === 4001);
  modal.state(false);
  await cancelled;
  assert.equal(modal.subscriptions(), 0);
  const retried = waitForWalletConnect(modal, 2000);
  modal.connect();
  assert.equal(await retried, address);
});

test('account published just after modal closes still completes', async () => {
  const modal = mockModal();
  const pending = waitForWalletConnect(modal, 2000);
  modal.state(false);
  modal.connect();
  assert.equal(await pending, address);
});

test('an existing WalletConnect session can supply its approved account', async () => {
  const modal = mockModal();
  modal.connect();
  assert.equal(await waitForWalletConnect(modal), address);
  assert.equal(modal.opens, 0);
  assert.equal(modal.subscriptions(), 0);
});

test('invalid account cannot complete; timeout closes the chooser and cleans up', async () => {
  const modal = mockModal();
  const pending = assert.rejects(waitForWalletConnect(modal, 30), /timed out/);
  modal.connect('invalid');
  await pending;
  assert.equal(modal.closes, 1);
  assert.equal(modal.subscriptions(), 0);
});

test('SDK opening failure is propagated and subscriptions are removed', async () => {
  const modal = mockModal();
  modal.open = async () => { throw new Error('SDK unavailable'); };
  await assert.rejects(waitForWalletConnect(modal), /SDK unavailable/);
  assert.equal(modal.subscriptions(), 0);
});
