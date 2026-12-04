import React from 'react';
import SandboxedApp from '@/components/SandboxedApp';
// src/system/security/PackageLoader.js

import { AppValidator } from './AppValidator';

export class PackageLoader {
  static async loadApprovedApps() {
    try {
      const response = await fetch('/api/packages/approved');
      const packages = await response.json();
      return packages.filter((pkg) => this.validatePackage(pkg));
    } catch (error) {
      console.error('Failed to load approved apps:', error);
      return [];
    }
  }

  static async loadDevApp(packageName) {
    if (process.env.NODE_ENV !== 'development') {
      throw new Error('Dev apps only allowed in development mode');
    }

    try {
      const response = await fetch(
        `/api/packages/dev?path=${encodeURIComponent(packageName)}`,
      );
      if (!response.ok) throw new Error('Unable to load development package');
      const appData = await response.json();

      const validation = AppValidator.validateApp(
        appData.manifest,
        appData.code,
      );
      if (!validation.valid) {
        throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
      }

      return {
        ...appData,
        isDev: true,
        signature: 'dev-unsigned',
      };
    } catch (error) {
      console.error('Failed to load dev app:', error);
      throw error;
    }
  }

  static validatePackage(pkg) {
    return (
      pkg.signature &&
      pkg.manifest &&
      AppValidator.validateSignature(pkg, pkg.signature)
    );
  }

  static createSandboxedComponent(appCode, manifest) {
    return function InstalledPackage() {
      return React.createElement(SandboxedApp, {
        code: appCode,
        title: manifest?.name,
      });
    };
  }
}
