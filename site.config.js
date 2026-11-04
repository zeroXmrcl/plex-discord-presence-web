// The one place to set where this site is hosted.
//
// Replace the placeholder below with your real origin (no trailing slash),
// or set it per build:  INSTALL_BASE_URL=https://get.example.org npm run build
//
// It ends up in the install commands on the page and in the usage comments
// inside dist/install.sh and dist/install.ps1.
export const INSTALL_BASE_URL = (process.env.INSTALL_BASE_URL || 'https://install.example.com').replace(/\/+$/, '');

// Shown as a link on the page (a plain link: nothing is fetched from it).
export const SOURCE_URL = 'https://github.com/zeroxmrcl/plex-discord-presence';
