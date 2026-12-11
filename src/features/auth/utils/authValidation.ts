export const isValidPhoneNumber = (phoneNumber: string): boolean =>
  /^\d{10}$/.test(phoneNumber.trim());

export const isValidEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

export const isValidIdentifier = (identifier: string): boolean => {
  const trimmed = identifier.trim();
  return isValidPhoneNumber(trimmed) || isValidEmail(trimmed);
};

export const isValidPassword = (password: string): boolean =>
  password.length >= 8 && password.length <= 128;

export const isValidOtp = (otp: string): boolean => /^\d{6}$/.test(otp.trim());

export const isValidName = (name: string): boolean => {
  const trimmed = name.trim();
  return trimmed.length >= 2 && trimmed.length <= 80;
};

export const isValidPincode = (pincode: string): boolean =>
  /^\d{6}$/.test(pincode.trim());
