"use client";

export interface Position {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  error?: string;
}

// The device's position when it can share it. Never rejects: a PC without
// location gives nulls and a reason.
export function getPosition(): Promise<Position> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) {
      resolve({ latitude: null, longitude: null, accuracy: null, error: "This browser cannot share its location." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (err) =>
        resolve({
          latitude: null,
          longitude: null,
          accuracy: null,
          error:
            err.code === err.PERMISSION_DENIED
              ? "Location permission was denied. Allow location for this site in your browser settings, then try again."
              : err.code === err.TIMEOUT
                ? "Finding your location took too long. Move near a window and try again."
                : "Your location is not available. Turn on location (GPS) and try again.",
        }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  });
}
