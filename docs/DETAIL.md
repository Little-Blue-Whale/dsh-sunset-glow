![A burning sunset: layered clouds lit orange above a low horizon](preview.svg)

Switch between sunset and sunrise at the top of the page. Both use the same curve; only two things differ:

- **The peak moment**: sunset versus sunrise. The window is still 20 minutes before to 28 minutes after.
- **How aerosol is judged**: mornings carry an inversion and a night's worth of particles, so AOD runs higher than it does at dusk. Most of that excess is water vapour (which scatters whiter) rather than dry haze, and applying the evening curve directly would systematically push sunrise scores down. The judgement therefore divides AOD by 1.35 before looking it up; the number shown in the interface is still the measured value.

Sunrise always shows the next one that has not happened yet — open the page in the afternoon and you get tomorrow morning. Sunset is always today's, flagged once it has passed.

The sky is the biggest variable. Grid data cannot resolve the scattered low cloud sitting on the horizon, so treat this as "worth looking up", not "guaranteed to burn".