#!/usr/bin/env bash
# One-off admin task, run once by the GitHub deploy after a successful upgrade, then emptied in the next commit.
# Never put a password here - only a bcrypt hash.
node scripts/setup.js set-password-hash bala@prowessiq.com '$2a$10$TMj1xt2qsHOtusWz1NYvqeFdNPQXtNDMeJvw3oKUzT03UFQZTR.SK' "Bala"
