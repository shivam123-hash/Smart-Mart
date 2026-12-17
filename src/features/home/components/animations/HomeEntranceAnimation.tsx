import React, { useEffect, useRef, useState, ReactNode } from 'react';
import { Animated, Easing, ViewStyle } from 'react-native';

export interface UseHomeEntranceAnimationResult {
  headerStyle: {
    opacity: Animated.Value;
    transform: { translateY: Animated.Value }[];
  };
  getCategoryStyle: (index: number) => {
    opacity: Animated.Value;
    transform: { translateX: Animated.Value }[];
  };
  getSectionStyle: (sectionIndex: number) => {
    opacity: Animated.Value;
    transform: { translateY: Animated.Value }[];
  };
  isHeaderLanded: boolean;
}

export const useHomeEntranceAnimation = (
  isLoading: boolean,
  categoryCount: number = 8,
  topInset: number = 47
): UseHomeEntranceAnimationResult => {
  const initialHeaderY = -(topInset + 90);

  const [isHeaderLanded, setIsHeaderLanded] = useState(false);

  const headerSlideY = useRef(new Animated.Value(initialHeaderY)).current;
  const headerOpacity = useRef(new Animated.Value(0)).current;

  const categoryAnims = useRef(
    Array.from({ length: categoryCount }, () => ({
      opacity: new Animated.Value(0),
      translateX: new Animated.Value(75),
    }))
  ).current;

  const feedSections = useRef([
    { opacity: new Animated.Value(0), translateY: new Animated.Value(40) }, // Banner
    { opacity: new Animated.Value(0), translateY: new Animated.Value(40) }, // Best Deals
    { opacity: new Animated.Value(0), translateY: new Animated.Value(40) }, // Near by you
    { opacity: new Animated.Value(0), translateY: new Animated.Value(40) }, // Order Again
  ]).current;

  useEffect(() => {
    if (!isLoading) {
      // Reset values to initial state
      headerSlideY.setValue(initialHeaderY);
      headerOpacity.setValue(0);
      categoryAnims.forEach((cat) => {
        cat.opacity.setValue(0);
        cat.translateX.setValue(36);
      });
      feedSections.forEach((sec) => {
        sec.opacity.setValue(0);
        sec.translateY.setValue(20);
      });

      const landTimer = setTimeout(() => {
        setIsHeaderLanded(true);
      }, 140);

      const ease = Easing.bezier(0.32, 0.72, 0, 1);

      // 1. Header Animation
      Animated.parallel([
        Animated.timing(headerSlideY, {
          toValue: 0,
          duration: 420,
          easing: ease,
          useNativeDriver: true,
        }),
        Animated.timing(headerOpacity, {
          toValue: 1,
          duration: 340,
          easing: ease,
          useNativeDriver: true,
        }),
      ]).start();

      // 2. Categories Horizontal Staggered Glide
      const catTimer = setTimeout(() => {
        const categoryAnimations = categoryAnims.map((cat) =>
          Animated.parallel([
            Animated.timing(cat.translateX, {
              toValue: 0,
              duration: 380,
              easing: ease,
              useNativeDriver: true,
            }),
            Animated.timing(cat.opacity, {
              toValue: 1,
              duration: 320,
              easing: ease,
              useNativeDriver: true,
            }),
          ])
        );

        Animated.stagger(32, categoryAnimations).start();
      }, 80);

      // 3. Staggered Feed Sections
      const sectionTimers = feedSections.map((section, idx) => {
        return setTimeout(() => {
          Animated.parallel([
            Animated.timing(section.translateY, {
              toValue: 0,
              duration: 400,
              easing: ease,
              useNativeDriver: true,
            }),
            Animated.timing(section.opacity, {
              toValue: 1,
              duration: 320,
              easing: ease,
              useNativeDriver: true,
            }),
          ]).start();
        }, 110 + idx * 65);
      });

      return () => {
        clearTimeout(landTimer);
        clearTimeout(catTimer);
        sectionTimers.forEach((t) => clearTimeout(t));
      };
    } else {
      setIsHeaderLanded(false);
    }
  }, [
    categoryAnims,
    feedSections,
    headerOpacity,
    headerSlideY,
    initialHeaderY,
    isLoading,
    topInset,
  ]);

  return {
    headerStyle: {
      opacity: headerOpacity,
      transform: [{ translateY: headerSlideY }],
    },
    getCategoryStyle: (index: number) => {
      const anim = categoryAnims[index] || {
        opacity: new Animated.Value(1),
        translateX: new Animated.Value(0),
      };
      return {
        opacity: anim.opacity,
        transform: [{ translateX: anim.translateX }],
      };
    },
    getSectionStyle: (sectionIndex: number) => {
      const section = feedSections[sectionIndex] || {
        opacity: new Animated.Value(1),
        translateY: new Animated.Value(0),
      };
      return {
        opacity: section.opacity,
        transform: [{ translateY: section.translateY }],
      };
    },
    isHeaderLanded,
  };
};

// Reusable UI Wrapper for Feed Sections
interface AnimatedSectionWrapperProps {
  style?: ViewStyle;
  animStyle: {
    opacity: Animated.Value;
    transform: { translateY: Animated.Value }[];
  };
  children: ReactNode;
}

export const AnimatedSectionWrapper: React.FC<AnimatedSectionWrapperProps> = ({
  style,
  animStyle,
  children,
}) => {
  return (
    <Animated.View style={[style, animStyle]}>
      {children}
    </Animated.View>
  );
};