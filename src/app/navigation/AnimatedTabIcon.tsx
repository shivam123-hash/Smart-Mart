import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Icon from '@react-native-vector-icons/feather';

type AnimatedTabIconProps = {
  name: React.ComponentProps<typeof Icon>['name'];
  color: string;
  size: number;
  focused: boolean;
  badgeCount?: number;
};

const AnimatedTabIcon = ({
  name,
  color,
  size,
  focused,
  badgeCount,
}: AnimatedTabIconProps) => {
  const scale = useRef(new Animated.Value(1)).current;
  const lift = useRef(new Animated.Value(focused ? 1 : 0)).current;

  useEffect(() => {
    if (!focused) {
      Animated.parallel([
        Animated.spring(scale, {
          toValue: 1,
          friction: 7,
          tension: 120,
          useNativeDriver: true,
        }),
        Animated.spring(lift, {
          toValue: 0,
          friction: 7,
          tension: 120,
          useNativeDriver: true,
        }),
      ]).start();
      return;
    }

    const bounce = Animated.parallel([
      Animated.sequence([
        Animated.spring(scale, {
          toValue: 1.18,
          friction: 4,
          tension: 170,
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          friction: 5,
          tension: 110,
          useNativeDriver: true,
        }),
      ]),
      Animated.spring(lift, {
        toValue: 1,
        friction: 6,
        tension: 120,
        useNativeDriver: true,
      }),
    ]);
    bounce.start();

    return () => bounce.stop();
  }, [focused, lift, scale]);

  return (
    <View style={styles.wrap}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.halo,
          {
            opacity: lift,
            transform: [
              {
                scaleX: lift.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.55, 1],
                }),
              },
            ],
          },
        ]}
      />
      <Animated.View
        style={{
          transform: [
            { scale },
            {
              translateY: lift.interpolate({
                inputRange: [0, 1],
                outputRange: [0, -1.5],
              }),
            },
          ],
        }}
      >
        <Icon name={name} size={size} color={color} />
      </Animated.View>
      {typeof badgeCount === 'number' && badgeCount > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            {badgeCount > 99 ? '99+' : String(badgeCount)}
          </Text>
        </View>
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.indicatorBar,
          {
            opacity: lift,
            transform: [
              {
                scaleX: lift.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.2, 1],
                }),
              },
            ],
          },
        ]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 56,
    height: 36,
  },
  halo: {
    position: 'absolute',
    width: 54,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#EAF5ED',
  },
  indicatorBar: {
    position: 'absolute',
    bottom: -4,
    width: 18,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#258B3E',
  },
  badge: {
    position: 'absolute',
    top: -1,
    right: 6,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: '#258B3E',
    borderWidth: 1.5,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontFamily: 'Poppins-Bold',
  },
});

export default AnimatedTabIcon;
