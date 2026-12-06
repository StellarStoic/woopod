// Multiple public relays carry encrypted NIP-46 messages, never private account keys.
export const SIGNER_RELAYS = ['wss://nos.lol', 'wss://relay.primal.net'];
export function connectionError(error) {
  if(error?.name === 'TimeoutError') return 'Connection timed out. Generate a new QR code and try again.';
  if(/subscription closed before connection/i.test(error?.message || '')) return 'Could not reach the connection relays. Check your connection, then generate a new QR code.';
  return error?.message || 'Connection failed. Please try again.';
}
