![A burning sunset: layered clouds lit orange above a low horizon](preview.svg)

Switch between sunset and sunrise at the top of the page. Both use the same curve; only two things differ:

- **The peak moment**: sunset versus sunrise. The window is still 20 minutes before to 28 minutes after.
- **How aerosol is judged**: mornings carry an inversion and a night's worth of particles, so AOD runs higher than it does at dusk. Most of that excess is water vapour (which scatters whiter) rather than dry haze, and applying the evening curve directly would systematically push sunrise scores down. The judgement therefore divides AOD by 1.35 before looking it up; the number shown in the interface is still the measured value.

Sunrise always shows the next one that has not happened yet — open the page in the afternoon and you get tomorrow morning. Sunset is always today's, flagged once it has passed.

The sky is the biggest variable. Grid data cannot resolve the scattered low cloud sitting on the horizon, so treat this as "worth looking up", not "guaranteed to burn".

## Reading the cloud layers

Each layer is a 0–100% scale: **the dot is that layer's cloud cover at the viewing moment**, and the shaded band is **its sweet spot**. A dot outside the band does not mean the layer is bad — the band only shows where it works best as a canvas. The colour and the sentence next to it say the same thing: green helps, amber is middling, red drags (when it is the heaviest deduction, the layer is tagged "Biggest drag").

## When it flips

Sunset flips to tomorrow at the **end of the viewing window** (sunset + 28 minutes), not at midnight. If the page is open it flips by itself, and the satellite frame changes to tomorrow's sunset frame too.

## How often it refreshes

The footer shows the update time and how long ago that was. While the page is open it pulls every 15 minutes normally, and every 5 minutes within two hours of the viewing window; coming back to the page pulls again as soon as the data is more than two minutes old. A failed automatic refresh keeps the old data and retries on the next tick.

Cloud cover and precipitation prefer Open-Meteo's 15-minute series (`minutely_15`), which interpolates more faithfully when sunset falls between two grid points; aerosol stays hourly.
