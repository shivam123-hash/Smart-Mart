import {
  isValidEmail,
  isValidIdentifier,
  isValidName,
  isValidOtp,
  isValidPassword,
  isValidPhoneNumber,
  isValidPincode,
} from './authValidation';

describe('authValidation', () => {
  it('accepts only 10-digit phone numbers', () => {
    expect(isValidPhoneNumber('9876543210')).toBe(true);
    expect(isValidPhoneNumber('123456789')).toBe(false);
    expect(isValidPhoneNumber('12345678901')).toBe(false);
    expect(isValidPhoneNumber('98765abc10')).toBe(false);
  });

  it('accepts valid email or 10-digit phone as login identifier', () => {
    expect(isValidIdentifier('9876543210')).toBe(true);
    expect(isValidIdentifier('user@example.com')).toBe(true);
    expect(isValidIdentifier('bad-identifier')).toBe(false);
    expect(isValidIdentifier('')).toBe(false);
  });

  it('validates email format', () => {
    expect(isValidEmail('aman@example.com')).toBe(true);
    expect(isValidEmail('aman@')).toBe(false);
  });

  it('validates password length between 8 and 128 characters', () => {
    expect(isValidPassword('Str0ng!Pass')).toBe(true);
    expect(isValidPassword('short7')).toBe(false);
    expect(isValidPassword('a'.repeat(129))).toBe(false);
  });

  it('accepts 6-digit OTPs', () => {
    expect(isValidOtp('482913')).toBe(true);
    expect(isValidOtp('1234')).toBe(false);
    expect(isValidOtp('12ab56')).toBe(false);
  });

  it('validates names (2-80 chars) and 6-digit pincodes', () => {
    expect(isValidName('Aman Sharma')).toBe(true);
    expect(isValidName('A')).toBe(false);
    expect(isValidPincode('411001')).toBe(true);
    expect(isValidPincode('41100')).toBe(false);
  });
});
