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

  // Status bar & background color trigger (switches to green once header sweeps down)
  const [isHeaderLanded, setIsHeaderLanded] = useState(false);

  // Step 1: Header slide down & fade in (starts from completely outside the top of the screen)
  const headerSlideY = useRef(new Animated.Value(initialHeaderY)).current;
  const headerOpacity = useRef(new Animated.Value(0)).current;

  // Step 2: Category cards horizontal spring from right
  const categoryAnims = useRef(
    Array.from({ length: categoryCount }, () => ({
      opacity: new Animated.Value(0),
      translateX: new Animated.Value(75),
    }))
  ).current;

  // Step 3: Remaining feed sections staggered fade & slide up
  const feedSections = useRef([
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

      // 1. Header Animation (Smooth ease-out glide)
      Animated.parallel([
        Animated.timing(headerSlideY, {
          toValue: 0,
          duration: 420,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: true,
        }),
        Animated.timing(headerOpacity, {
          toValue: 1,
          duration: 320,
          useNativeDriver: true,
        }),
      ]).start();

      // 2. Categories Horizontal Staggered Glide
      const catTimer = setTimeout(() => {
        const categoryAnimations = categoryAnims.map((cat) =>
          Animated.parallel([
            Animated.timing(cat.translateX, {
              toValue: 0,
              duration: 360,
              easing: Easing.bezier(0.22, 1, 0.36, 1),
              useNativeDriver: true,
            }),
            Animated.timing(cat.opacity, {
              toValue: 1,
              duration: 300,
              useNativeDriver: true,
            }),
          ])
        );

        Animated.stagger(36, categoryAnimations).start();
      }, 110);

      // 3. Staggered Feed Sections (Smooth slide up)
      const sectionTimers = feedSections.map((section, idx) => {
        return setTimeout(() => {
          Animated.parallel([
            Animated.timing(section.translateY, {
              toValue: 0,
              duration: 380,
              easing: Easing.bezier(0.22, 1, 0.36, 1),
              useNativeDriver: true,
            }),
            Animated.timing(section.opacity, {
              toValue: 1,
              duration: 300,
              useNativeDriver: true,
            }),
          ]).start();
        }, 160 + idx * 80);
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
