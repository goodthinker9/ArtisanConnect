/// <reference types="jest" />

import { Platform } from 'react-native';

beforeAll(() => {
  (Platform as { OS: string }).OS = 'web';
});

import {
  MAX_PROFILE_IMAGE_SIZE_BYTES,
  UploadProfileImageFile,
  createProfileImageUploadFile,
  validateProfileImageFile,
  inferProfileImageMimeType,
} from '@/services/artisanApi';

describe('profile image helpers on web', () => {
  it('infers supported MIME types from file names', () => {
    expect(inferProfileImageMimeType('photo.jpg', '')).toBe('image/jpeg');
    expect(inferProfileImageMimeType('photo.png', '')).toBe('image/png');
    expect(inferProfileImageMimeType('photo.webp', '')).toBe('image/webp');
  });

  it('rejects unsupported or oversized files', () => {
    const oversized: UploadProfileImageFile = {
      uri: 'blob:oversized',
      name: 'big.jpg',
      size: MAX_PROFILE_IMAGE_SIZE_BYTES + 1,
      mimeType: 'image/jpeg',
    };
    expect(validateProfileImageFile(oversized)).toBe('Image exceeds the 5 MB size limit.');

    const unsupported: UploadProfileImageFile = {
      uri: 'blob:bad',
      name: 'doc.pdf',
      size: 100,
      mimeType: 'application/pdf',
    };
    expect(validateProfileImageFile(unsupported)).toBe(
      'Only JPEG, PNG, and WebP images are supported.'
    );
  });

  it('creates a browser File from the selected image URI', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['image-bytes'], { type: 'image/png' }),
    });
    (globalThis as any).fetch = fetchMock;

    const file: UploadProfileImageFile = {
      uri: 'blob:http://localhost/test-image',
      name: 'profile.png',
      size: 12,
      mimeType: 'image/png',
    };

    const uploadFile = await createProfileImageUploadFile(file);

    expect(fetchMock).toHaveBeenCalledWith(file.uri);
    expect(uploadFile).toBeInstanceOf(File);
    expect((uploadFile as File).name).toBe('profile.png');
    expect((uploadFile as File).type).toBe('image/png');
  });

  it('throws a network error when the web image cannot be read', async () => {
    (globalThis as any).fetch = jest.fn().mockResolvedValue({ ok: false });

    const file: UploadProfileImageFile = {
      uri: 'blob:http://localhost/bad-image',
      name: 'profile.png',
      size: 12,
      mimeType: 'image/png',
    };

    await expect(createProfileImageUploadFile(file)).rejects.toThrow(
      'Could not read the selected image file.'
    );
  });
});