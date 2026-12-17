import { Easing } from 'react-native';
import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';

/**
 * Shared smooth directional transition configuration for bottom-tab navigators.
 * Uses a silky 380ms push curve (0.32, 0.72, 0, 1) with clear directional glide
 * and bleed-free cross-fade over a light background while freezing blurred tabs.
 */
export const SMOOTH_TAB_SCREEN_OPTIONS: BottomTabNavigationOptions = {
  freezeOnBlur: true,
  sceneStyle: { backgroundColor: '#f8f9fa' },
  transitionSpec: {
    animation: 'timing',
    config: {
      duration: 380,
      easing: Easing.bezier(0.32, 0.72, 0, 1),
    },
  },
  sceneStyleInterpolator: ({ current }) => ({
    sceneStyle: {
      opacity: current.progress.interpolate({
        inputRange: [-1, -0.78, 0, 0.78, 1],
        outputRange: [0, 0.92, 1, 0.92, 0],
        extrapolate: 'clamp',
      }),
      transform: [
        {
          translateX: current.progress.interpolate({
            inputRange: [-1, 0, 1],
            outputRange: [-40, 0, 40],
            extrapolate: 'clamp',
          }),
        },
      ],
    },
  }),
};
