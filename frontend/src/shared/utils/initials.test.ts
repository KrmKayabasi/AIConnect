import { describe, expect, it } from 'vitest';
import { getInitials } from './initials';

describe('getInitials', () => {
  it('uses the first letters of the first and last word', () => {
    expect(getInitials('Kerem Kayabaş')).toBe('KK');
    expect(getInitials('Mira  Ana Chen')).toBe('MC');
  });

  it('splits usernames on underscores, dots and hyphens', () => {
    expect(getInitials('kerem_kayabas')).toBe('KK');
    expect(getInitials('mira.chen')).toBe('MC');
    expect(getInitials('ali-veli')).toBe('AV');
  });

  it('uses the first two letters of a single word', () => {
    expect(getInitials('KeremKayabas')).toBe('KE');
    expect(getInitials('@kerem')).toBe('KE');
  });

  it('returns a placeholder for an empty name', () => {
    expect(getInitials('')).toBe('?');
    expect(getInitials('   ')).toBe('?');
    expect(getInitials(undefined)).toBe('?');
    expect(getInitials(null)).toBe('?');
  });
});
