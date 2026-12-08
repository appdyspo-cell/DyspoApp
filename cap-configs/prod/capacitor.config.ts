/// <reference types="@capacitor-firebase/messaging" />

import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.liaisongraphique.dyspo',
  appName: 'dyspo!',
  webDir: 'www',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    FirebaseMessaging: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },

    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ['google.com'],
    },

    // Icônes foncées même en mode sombre : l'app a toujours un fond clair
    StatusBar: {
      style: 'LIGHT',
    },

    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: true,
      androidSplashResourceName: 'splash',
    },
  },
  ios: {
    path: 'ios/prod',
    appendUserAgent: 'ios:application',
    webContentsDebuggingEnabled: false,
  },
  android: {
    path: 'android/prod',
    webContentsDebuggingEnabled: false,
  },
};

export default config;
