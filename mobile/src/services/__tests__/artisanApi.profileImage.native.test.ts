/// <reference types="jest" />

import { Platform } from 'react-native';

beforeAll(() => {
  (Platform as { OS: string }).OS = 'ios';
});

import {
  UploadProfileImageFile,
  createProfileImageUploadFile,
} from '@/services/artisanApi';

describe('profile image helpers on native', () => {
  it('returns a React Native file descriptor instead of using expo-file-system', async () => {
    const file: UploadProfileImageFile = {
      uri: 'file:///cache/profile.jpg',
      name: 'profile.jpg',
      size: 12,
      mimeType: 'image/jpeg',
    };

    const uploadFile = await createProfileImageUploadFile(file);

    expect(uploadFile).toEqual({
      uri: 'file:///cache/profile.jpg',
      name: 'profile.jpg',
      type: 'image/jpeg',
    });
  });
});