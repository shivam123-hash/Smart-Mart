import { PermissionsAndroid, Platform } from 'react-native';

export interface DeviceCoords {
  lat: number;
  lng: number;
}

export async function requestLocationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  try {
    const already = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );
    if (already) return true;
    const status = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );
    return status === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function getCurrentDeviceLocation(timeoutMs = 6000): Promise<DeviceCoords | null> {
  const granted = await requestLocationPermission();
  if (!granted) {
    return null;
  }
  const geo = (globalThis as {
    navigator?: {
      geolocation?: {
        getCurrentPosition?: (
          success: (pos: { coords: { latitude: number; longitude: number } }) => void,
          error: () => void,
          options: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number },
        ) => void;
      };
    };
  })?.navigator?.geolocation;

  if (!geo?.getCurrentPosition) {
    return null;
  }

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs + 500);

    try {
      geo.getCurrentPosition?.(
        (position) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const lat = position?.coords?.latitude;
          const lng = position?.coords?.longitude;
          if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
            resolve({ lat, lng });
          } else {
            resolve(null);
          }
        },
        () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 30_000 },
      );
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}
