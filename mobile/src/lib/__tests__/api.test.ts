/// <reference types="jest" />

describe('getApiBaseUrl', () => {
  const PRODUCTION_API_URL = 'https://artisanconnect-bsys.onrender.com';

  beforeEach(() => {
    jest.resetModules();
    delete process.env.EXPO_PUBLIC_API_URL;
    delete (globalThis as any).window;
  });

  it('uses localhost:4000 for Expo web development', () => {
    (globalThis as any).window = { location: { hostname: 'localhost' } };
    jest.doMock('expo-constants', () => ({
      default: {
        expoConfig: { extra: { apiUrl: PRODUCTION_API_URL } },
        hostUri: null,
        expoGoConfig: null,
      },
    }));
    jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

    const { getApiBaseUrl } = require('@/lib/api');
    expect(getApiBaseUrl()).toBe('http://localhost:4000');
  });

  it('uses the configured production API URL for production web builds', () => {
    (globalThis as any).window = {
      location: { hostname: 'artisanconnect.example.com' },
    };
    jest.doMock('expo-constants', () => ({
      default: {
        expoConfig: { extra: { apiUrl: PRODUCTION_API_URL } },
        hostUri: null,
        expoGoConfig: null,
      },
    }));
    jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

    const { getApiBaseUrl } = require('@/lib/api');
    expect(getApiBaseUrl()).toBe(PRODUCTION_API_URL);
  });

  it('preserves native API URL behavior', () => {
    jest.doMock('expo-constants', () => ({
      default: {
        expoConfig: { extra: { apiUrl: PRODUCTION_API_URL } },
        hostUri: '192.168.1.10:8081',
        expoGoConfig: null,
      },
    }));
    jest.doMock('react-native', () => ({ Platform: { OS: 'ios' } }));

    const { getApiBaseUrl } = require('@/lib/api');
    expect(getApiBaseUrl()).toBe(PRODUCTION_API_URL);
  });

  it('uses EXPO_PUBLIC_API_URL for native development when no configured URL exists', () => {
    process.env.EXPO_PUBLIC_API_URL = 'http://192.168.1.20:4000';
    jest.doMock('expo-constants', () => ({
      default: {
        expoConfig: { extra: {} },
        hostUri: null,
        expoGoConfig: null,
      },
    }));
    jest.doMock('react-native', () => ({ Platform: { OS: 'android' } }));

    const { getApiBaseUrl } = require('@/lib/api');
    expect(getApiBaseUrl()).toBe('http://192.168.1.20:4000');
  });
});