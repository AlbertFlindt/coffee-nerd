// The version line in Settings: the release alone, the way it is named on GitHub and in the
// CHANGELOG. When the build was made is left out: it said nothing a person could use.

/** "Version 2.1.0" from the release (package.json). */
export function versionText(release: string): string {
  return `Version ${release}`;
}
