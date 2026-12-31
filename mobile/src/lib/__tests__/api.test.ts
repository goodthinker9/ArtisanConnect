/// <reference types="jest" />

describe('getApiBaseUrl', () => {
  const PRODUCTION_API_URL = 'https://artisanconnect-bsys.onrender.com';

  const originalDev = (globalThis as any).__DEV__;

  beforeEach(() => {
    jest.resetModules();
    delete process.env.EXPO_PUBLIC_API_URL;
    delete (globalThis as any).window;
    (globalThis as any).__DEV__ = true;
  });

  afterAll(() => {
    (globalThis as any).__DEV__ = originalDev;
  });

  it('uses localhost:4000 for Expo web development', () => {
    (globalThis as any).__DEV__ = true;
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

  it('uses the configured HTTPS API URL for production web builds even on localhost or 127.0.0.1', () => {
    (globalThis as any).__DEV__ = false;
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
    expect(getApiBaseUrl()).toBe(PRODUCTION_API_URL);

    jest.resetModules();
    (globalThis as any).__DEV__ = false;
    (globalThis as any).window = { location: { hostname: '127.0.0.1' } };
    jest.doMock('expo-constants', () => ({
      default: {
        expoConfig: { extra: { apiUrl: PRODUCTION_API_URL } },
        hostUri: null,
        expoGoConfig: null,
      },
    }));
    jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

    const { getApiBaseUrl: getApiBaseUrlLoopback } = require('@/lib/api');
    expect(getApiBaseUrlLoopback()).toBe(PRODUCTION_API_URL);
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