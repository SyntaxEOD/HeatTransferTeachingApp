# Conduction Workbench

An interactive conduction lab in **Yunus A. Çengel** notation. Students turn assumptions on and off, watch terms drop out of the heat equation or the control-volume balance, and see how a physical boundary condition — especially the sign in Fourier’s law — becomes the condition that fixes the temperature profile.

Cancelled terms are drawn with a diagonal downslash through the mathematics and a `→ 0` badge, the same gesture as crossing a term off a whiteboard.

## What it solves

Closed form covers steady, constant-\(k\) conduction in one dimension, steady constant-\(k\) conduction on a Cartesian rectangle by separation of variables, and steady constant-\(k\) conduction in a Cartesian block by a double Fourier series:

- Cartesian plane wall, \(T(x)\) on \(0 \le x \le L\)
- Hollow cylinder, \(T(r)\) on \(r_1 \le r \le r_2\), and a solid cylinder on \(0 \le r \le r_0\) with symmetry at \(r = 0\)
- Hollow sphere and solid sphere, with the same radial domains

Cartesian, cylindrical \((r,\phi,z)\), and spherical \((r,\theta,\phi)\) each show Çengel’s Chapter 2 equation, variable-\(k\) and constant-\(k\). A steady Cartesian rectangle is solved by separation of variables with superposition. A steady Cartesian block is solved by a double Fourier series with the same superposition. Cylindrical and spherical 2-D and 3-D setups are solved where the eigenfunctions separate. Variable \(k\) is not integrated in closed form.

Transient conduction follows the methods Çengel uses: lumped analysis with the Biot criterion \(\mathrm{Bi} < 0.1\), the one-term approximation and the full series for a plane wall, a solid cylinder, and a solid sphere, the complementary-error-function solutions for a semi-infinite solid, and product solutions for a rectangular bar, a rectangular solid, and a short cylinder. A setup the controls can make that is outside those treatments is explained in plain English and no temperature field is returned.

Çengel’s *Heat and Mass Transfer: Fundamentals and Applications* treats two-dimensional steady conduction numerically in Section 5-4. The series used here is the classical separation-of-variables solution of the same rectangle. The starred separation-of-variables section in that book is written for one-dimensional transient conduction and states the rule used here: if more than one term is nonhomogeneous, split the problem and add the solutions. Equation numbers from that section are not cited.

The diagrams:

- 1-D Cartesian: the plane-wall cross-section
- 2-D Cartesian: a plate with clickable left, right, top, and bottom edges and \(+x/-x/+y/-y\) arrows, plus a contour plot, isotherms, and a slice at a chosen \(y\)
- 3-D Cartesian: a rotatable block (drag, or Front / Top / Side / Corner) drawn in SVG, scaled with \(L\), \(H\), and \(W\), with clickable labeled faces and \(+x/-x/+y/-y/+z/-z\) arrows, plus a slice on a chosen plane and a control for the number of series modes
- Cylindrical and spherical: a radial cross-section with the inner surface (or the centerline) and the outer surface, plus radial heat-flux arrows

Chapter 2 presets include the cooled wall with generation, a resistance wire, an insulated pipe, a spherical shell, and a fuel sphere.

## Notation

| Symbol | Meaning | Unit |
| --- | --- | --- |
| \(\dot{Q}\) | heat transfer rate | W |
| \(\dot{q}\) | heat flux | W/m² |
| \(\dot{e}_{\text{gen}}\) | volumetric heat generation | W/m³ |
| \(k\) | thermal conductivity | W/m·°C |
| \(\alpha = k/(\rho c)\) | thermal diffusivity | m²/s |

Fourier’s law keeps the minus sign. Positive \(\dot{q}_x\) points in \(+x\), and positive \(\dot{q}_r\) points in \(+r\) (outward). On an inner or left surface, heat entering the material is the positive component. On an outer or right surface, heat leaving the material is the positive component.

A steady constant-\(k\) solution exists for two Neumann conditions only when the global balance closes. For the wall that statement is

\[
\dot{q}_x(0) - \dot{q}_x(L) + \dot{e}_{\text{gen}} L = 0
\]

in W/m². A hollow cylinder, per unit length, needs

\[
2 r_1 \dot{q}_r(r_1) - 2 r_2 \dot{q}_r(r_2) + \dot{e}_{\text{gen}}(r_2^2 - r_1^2) = 0
\]

in W/m. A hollow sphere needs

\[
r_1^2 \dot{q}_r(r_1) - r_2^2 \dot{q}_r(r_2) + \frac{\dot{e}_{\text{gen}}}{3}(r_2^3 - r_1^3) = 0
\]

in W. When the balance holds but neither boundary sets a temperature, the profile is unique only up to a constant.

## Web

```bash
npm install
npm test          # Vitest: Cartesian, cylindrical, and spherical 1-D cases
npm run dev       # http://localhost:5173
npm run build     # typecheck + static bundle in dist/
npm run preview
```

The Vite `base` is `./`, so the same `dist/` loads from a file URL inside the Android and desktop shells.

`npm test` and `npm run build` were run on this tree: 243 tests passed and the production bundle completed with no errors.

## Android (debug APK)

`capacitor.config.ts` sets `appId` to `edu.cengel.conduction`, `webDir` to `dist`, and the Android scheme to `https`. The Capacitor Android project is in `android/`.

```bash
npm run android:sync   # npm run build, then copy dist/ into the Android project
npm run android:apk    # sync, then ./gradlew assembleDebug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. Open the project in Android Studio with `npx cap open android` if you would rather build there.

`npx cap sync android` was run successfully in this environment. Producing the APK also needs a local Android SDK (`ANDROID_HOME` or `ANDROID_SDK_ROOT`) and a JDK. This machine has Java and does not have the Android SDK, so `assembleDebug` was not run here. After the SDK is installed, `npm run android:apk` is the command that builds it. `npm run android:add` recreates `android/` only if that directory has been removed.

## Desktop (Tauri)

The desktop shell is Tauri 2 under `src-tauri/`. `npm run tauri:build` runs the web build, then packages the current operating system:

- Windows: an `.exe` installer (NSIS) and an MSI
- macOS: a `.dmg` and an `.app`
- Linux: a `.deb`, an `.rpm`, and an AppImage

```bash
# Rust 1.100.1, pinned by rust-toolchain.toml. rustup installs it on first use.
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Linux packages the Tauri shell needs (Debian/Ubuntu names):
sudo apt-get install -y libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf build-essential pkg-config libssl-dev

npm install
npm run tauri:dev      # desktop window against the Vite dev server
npm run tauri:build    # installers in src-tauri/target/release/bundle/
```

On macOS, Xcode command-line tools are required. On Windows, the Microsoft C++ build tools and the WebView2 runtime are required. Tauri’s bundler only emits the packages for the OS you are building on. On this Linux machine `npm run tauri:build` completed and wrote a `.deb`, an `.rpm`, an AppImage, and a pacman archive under `src-tauri/target/release/bundle/`.

## GitHub Actions

`.github/workflows/build-installers.yml` runs on a manual dispatch, on a push to `main`, and on tags named `v*`.

- The Windows job runs the tests and `npm run tauri:build`, then uploads the `.exe` and `.msi` from `src-tauri/target/release/bundle/`.
- The Ubuntu job uses Temurin 21 and Android SDK 35, runs `npm run build` and `npx cap sync android`, then `./gradlew assembleDebug`, and uploads `app-debug.apk`.

## Solver layout

`src/physics/solve.ts` builds the two boundary rows for \(C_1\) and \(C_2\). The plane-wall rows are cross-checked by `src/physics/algebra.ts`. Radial rows use the same solver: \(T = -( \dot{e}_{\text{gen}}/(4k) ) r^2 + C_1 \ln r + C_2\) in a cylinder and \(T = -( \dot{e}_{\text{gen}}/(6k) ) r^2 + C_1/r + C_2\) in a sphere. A solid body forces \(C_1 = 0\) so the center stays finite. `src/physics/equation.ts` is Çengel’s differential equation and the control-volume reduction, including the cylindrical shell \(2\pi r L \Delta r\) and the spherical shell \(4\pi r^2 \Delta r\).
