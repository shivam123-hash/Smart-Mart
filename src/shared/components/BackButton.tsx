import React from 'react';
import { StyleProp, StyleSheet, ViewStyle } from 'react-native';
import Icon from '@react-native-vector-icons/feather';
import TouchableOpacity from './AnimatedTouchableOpacity';

interface BackButtonProps {
  onPress: () => void;
  variant?: 'light' | 'hero';
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const BackButton: React.FC<BackButtonProps> = ({
  onPress,
  variant = 'light',
  accessibilityLabel = 'Go back',
  style,
}) => {
  const isHero = variant === 'hero';
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.button,
        isHero ? styles.heroButton : styles.lightButton,
        style,
      ]}
    >
      <Icon
        name="chevron-left"
        size={22}
        color={isHero ? '#ffffff' : '#1A632C'}
        style={styles.iconOffset}
      />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  lightButton: {
    backgroundColor: '#F3F6F4',
    borderColor: '#E5EDE7',
  },
  heroButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  iconOffset: {
    marginRight: 1,
  },
});

export default BackButton;
