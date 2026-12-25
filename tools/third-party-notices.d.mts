export interface BundledPackage {
  name: string;
  version: string;
  license: string;
  licenseText: string;
  notices: { file: string; text: string }[];
  url?: string;
}

export function bundledPackages(root?: string): BundledPackage[];
export function generateThirdPartyLicenses(root?: string): string;
