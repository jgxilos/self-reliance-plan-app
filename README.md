# SelfReliancePath: Digital Family & Personal Self-Reliance Planner

**Course:** WDD 330 – Web Frontend Development II (BYU–Idaho)  
**Technology Stack:** Semantic HTML5, Modern CSS3 (`@media print`, animations, transitions, responsive Grid/Flexbox), and Vanilla ES6+ JavaScript (ES Modules, zero JS frameworks).

## Overview

**SelfReliancePath** digitizes the official _Self-Reliance Plan_ worksheet into an interactive, privacy-first single-page web application. It guides individuals and families through a structured 7-stage wizard (Steps 0–6) with automated USD financial calculations, local browser persistence (`localStorage`), contextual scripture and prudence tips from third-party REST APIs, a structured local JSON resource catalog, and a clean 2-page print/PDF layout ready for leadership consultations.

## Key Features

- **7-Stage Guided Wizard (`WizardController.mjs`):** Interactive sidebar stepper, completion states, progress bar, and step-by-step navigation across Member Info, Needs Assessment, Monthly Income & Expenses, Other Resources, Action Plan, Work/Service, and Commitment & Signatures.
- **Real-Time USD Financial Calculator (`BudgetCalculator.mjs`):** Sums household income streams, fixed/custom monthly expenses, reducible expenses, material reserves, and skill earning potential without `NaN` errors, dynamically updating surplus/deficit status badges.
- **Client-Side Validation & Dynamic Tables (`main.js`, `RenderUtils.mjs`):** Prevents negative currency entries, enforces valid future target dates (`min` date validation), and supports adding/removing household members, custom expenses, reducible expenses, skills, and action plan rows.
- **Third-Party REST APIs & Local JSON Catalog (`ExternalServices.mjs`, `data/resources.json`):**
  - **Bible API** (`https://bible-api.com/`) for stewardship and diligence scriptures.
  - **Advice Slip API** (`https://api.adviceslip.com/advice`) for practical prudence tips.
  - **DummyJSON Quotes API** (`https://dummyjson.com/quotes/random`) for perseverance reflections with timeout and offline fallback protection.
  - **Local JSON Catalog** (`data/resources.json`) featuring 8 structured self-reliance resources with 10 attributes per item rendered dynamically in Steps 3 and 4.
- **Automatic Local Storage & Draft Recovery (`StorageService.mjs`):** Auto-saves form inputs, checkboxes, dynamic table rows, active step, and finalization state to `window.localStorage` with timestamped status feedback and a confirmed **Reset / Clear Plan** action.
- **Official 2-Page Print / PDF View (`css/print.css`):** Formats the completed plan into a clean two-page printable document mirroring the official Self-Reliance Plan layout.

## Project Structure

```text
self-reliance-plan-app/
├── assets/
│   └── favicon.svg
├── css/
│   ├── print.css
│   └── styles.css
├── data/
│   └── resources.json
├── js/
│   ├── BudgetCalculator.mjs
│   ├── ExternalServices.mjs
│   ├── main.js
│   ├── RenderUtils.mjs
│   ├── StorageService.mjs
│   └── WizardController.mjs
├── .eslintrc.json
├── .gitignore
├── index.html
└── README.md
```
