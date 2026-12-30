// Shared by the Worker and the private repository's deployment script.
export function emailAddress(value: unknown) {
  if (typeof value !== 'string') throw new Error('Missing reader email');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
    throw new Error('Invalid reader email');
  }
  return email;
}

export async function readerIdentity(value: unknown) {
  const email = emailAddress(value);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
  const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return { email, id };
}

export type Reader = Awaited<ReturnType<typeof readerIdentity>>;
