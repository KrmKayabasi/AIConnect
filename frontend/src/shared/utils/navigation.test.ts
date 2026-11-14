import { describe, expect, it } from 'vitest';
import { buildLoginRedirectUrl, isAuthRoutePath, sanitizeNextPath } from './navigation';

describe('navigation utilities', () => {
  it('detects auth route paths across trailing slashes and letter case', () => {
    expect(isAuthRoutePath('/login')).toBe(true);
    expect(isAuthRoutePath('/login/')).toBe(true);
    expect(isAuthRoutePath('/LOGIN')).toBe(true);
    expect(isAuthRoutePath('/Login///')).toBe(true);
    expect(isAuthRoutePath('/register')).toBe(true);
    expect(isAuthRoutePath('/register/')).toBe(true);
    expect(isAuthRoutePath('/Register')).toBe(true);
    expect(isAuthRoutePath('/profile')).toBe(false);
    expect(isAuthRoutePath('/')).toBe(false);
  });

  it('sanitizes ?next= paths and blocks open redirects or auth-route loops', () => {
    expect(sanitizeNextPath('/settings?tab=security#top')).toBe('/settings?tab=security#top');
    expect(sanitizeNextPath('/u/mira')).toBe('/u/mira');

    expect(sanitizeNextPath('https://evil.example/phish')).toBe('/');
    expect(sanitizeNextPath('//evil.example/phish')).toBe('/');
    expect(sanitizeNextPath('///evil.example/phish')).toBe('/');
    expect(sanitizeNextPath('/\\evil.example')).toBe('/');
    expect(sanitizeNextPath('/login')).toBe('/');
    expect(sanitizeNextPath('/login/')).toBe('/');
    expect(sanitizeNextPath('/LOGIN?next=/settings')).toBe('/');
    expect(sanitizeNextPath('/register/')).toBe('/');
    expect(sanitizeNextPath('/Register')).toBe('/');
    expect(sanitizeNextPath('   ')).toBe('/');
    expect(sanitizeNextPath(null)).toBe('/');
  });

  it('builds /login redirect URLs with optional session-expired reason', () => {
    expect(buildLoginRedirectUrl({ pathname: '/profile', search: '?tab=posts' })).toBe(
      '/login?next=%2Fprofile%3Ftab%3Dposts',
    );
    expect(buildLoginRedirectUrl({ pathname: '/login/' }, { sessionExpired: true })).toBe(
      '/login?next=%2F&reason=session-expired',
    );
  });
});
