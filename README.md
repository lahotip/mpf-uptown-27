# MPF Uptown Planner 2027-28

Static web app (HTML, CSS, JavaScript) for GitHub Pages. Login and private data use Firebase project `mpf-uptown-planner-app`.

## Files
- `index.html`, `css/`, `js/` - the app
- `data/` - public reference data (bye-law extracts, past rates, ideas, SOP percentages). No names or contacts.
- `firestore.rules` - paste into Firebase console, Firestore Database, Rules, then Publish

## Set up (once)
1. Firebase console, Authentication: Google sign-in enabled.
2. Firebase console, Firestore Database: created (Standard, Mumbai, production mode).
3. Firestore, Rules: replace everything with `firestore.rules`, click Publish.
4. Firestore, Data: collection `users`, document ID = President's Google email in lowercase, fields:
   `email` (string), `name` (string), `role` = `president`, `portfolio` = `President`, `active` = true (boolean).
5. Upload this folder's contents to a public GitHub repository, then Settings, Pages, Deploy from a branch, main, / (root).
6. Firebase console, Authentication, Settings, Authorized domains: add `<github-username>.github.io`.

## Roles
President (super admin), Secretary, Treasurer, Director. The President adds people on the People screen.
