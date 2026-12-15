import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Modal,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LocalizedText from '../../i18n/LocalizedText';
import TouchableOpacity from '../AnimatedTouchableOpacity';

type FeedbackKind = 'success' | 'error' | 'info';

interface DialogState {
  title: string;
  message: string;
  actionLabel: string;
}

interface FeedbackContextValue {
  showDialog: (title: string, message: string, actionLabel?: string) => void;
  showToast: (message: string, kind?: FeedbackKind) => void;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

const TOAST_DURATION_MS = 2800;

export const FeedbackProvider = ({ children }: React.PropsWithChildren) => {
  const insets = useSafeAreaInsets();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [toast, setToast] = useState<{ message: string; kind: FeedbackKind } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTranslateY = useRef(new Animated.Value(-12)).current;
  const dialogScale = useRef(new Animated.Value(0.86)).current;
  const dialogOpacity = useRef(new Animated.Value(0)).current;
  const dialogTranslateY = useRef(new Animated.Value(22)).current;
  const dialogIconScale = useRef(new Animated.Value(0.7)).current;

  const showDialog = useCallback((title: string, message: string, actionLabel = 'OK') => {
    setDialog({ title, message, actionLabel });
    dialogScale.setValue(0.92);
    dialogOpacity.setValue(0);
    dialogTranslateY.setValue(14);
    dialogIconScale.setValue(0.8);
    Animated.parallel([
      Animated.timing(dialogOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.spring(dialogScale, {
        toValue: 1,
        damping: 20,
        stiffness: 240,
        mass: 0.8,
        useNativeDriver: true,
      }),
      Animated.spring(dialogTranslateY, {
        toValue: 0,
        damping: 20,
        stiffness: 240,
        mass: 0.8,
        useNativeDriver: true,
      }),
      Animated.spring(dialogIconScale, {
        toValue: 1,
        delay: 40,
        damping: 16,
        stiffness: 220,
        mass: 0.75,
        useNativeDriver: true,
      }),
    ]).start();
  }, [dialogIconScale, dialogOpacity, dialogScale, dialogTranslateY]);

  const showToast = useCallback((message: string, kind: FeedbackKind = 'info') => {
    if (toastTimer.current) {
      clearTimeout(toastTimer.current);
    }
    setToast({ message, kind });
    toastOpacity.setValue(0);
    toastTranslateY.setValue(14);
    Animated.parallel([
      Animated.timing(toastOpacity, {
        toValue: 1,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.spring(toastTranslateY, {
        toValue: 0,
        damping: 20,
        stiffness: 240,
        mass: 0.8,
        useNativeDriver: true,
      }),
    ]).start();
    toastTimer.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastOpacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(toastTranslateY, {
          toValue: 14,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setToast(null);
        }
      });
      toastTimer.current = null;
    }, TOAST_DURATION_MS);
  }, [toastOpacity, toastTranslateY]);

  useEffect(() => () => {
    if (toastTimer.current) {
      clearTimeout(toastTimer.current);
    }
  }, []);

  const value = useMemo(() => ({ showDialog, showToast }), [showDialog, showToast]);
  const toastBgColor = toast?.kind === 'error'
    ? '#D64545'
    : toast?.kind === 'success'
      ? '#258B3E'
      : '#1A632C';
  const toastIconColor = '#ffffff';
  const toastIcon = toast?.kind === 'error'
    ? 'alert-circle'
    : toast?.kind === 'success'
      ? 'check-circle'
      : 'info';

  return (
    <FeedbackContext.Provider value={value}>
      <View style={styles.root}>
        {children}
        {toast && (
          <View
            pointerEvents="none"
            style={[styles.toastWrapper, { bottom: Math.max(insets.bottom, 12) + 74 }]}
          >
            <Animated.View
              accessibilityRole="alert"
              style={[
                styles.toast,
                {
                  backgroundColor: toastBgColor,
                  opacity: toastOpacity,
                  transform: [{ translateY: toastTranslateY }],
                },
              ]}
            >
              <Icon name={toastIcon} size={17} color={toastIconColor} />
              <LocalizedText style={styles.toastText} numberOfLines={2}>
                {toast.message}
              </LocalizedText>
            </Animated.View>
          </View>
        )}
      </View>
      <Modal
        transparent
        visible={dialog !== null}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setDialog(null)}
      >
        <View style={styles.dialogRoot}>
          <TouchableWithoutFeedback onPress={() => setDialog(null)}>
            <View style={styles.backdrop} />
          </TouchableWithoutFeedback>
          {dialog && (
            <Animated.View
              accessibilityRole="alert"
              accessibilityViewIsModal
              style={[
                styles.dialog,
                {
                  opacity: dialogOpacity,
                  transform: [
                    { translateY: dialogTranslateY },
                    { scale: dialogScale },
                  ],
                },
              ]}
            >
              <View style={styles.dialogAccentBar} />
              <Animated.View
                style={[
                  styles.dialogIcon,
                  { transform: [{ scale: dialogIconScale }] },
                ]}
              >
                <Icon name="info" size={24} color="#258B3E" />
              </Animated.View>
              <LocalizedText style={styles.dialogTitle}>{dialog.title}</LocalizedText>
              <LocalizedText style={styles.dialogMessage}>{dialog.message}</LocalizedText>
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.dialogButton}
                activeOpacity={0.85}
                onPress={() => setDialog(null)}
              >
                <LocalizedText style={styles.dialogButtonText}>{dialog.actionLabel}</LocalizedText>
              </TouchableOpacity>
            </Animated.View>
          )}
        </View>
      </Modal>
    </FeedbackContext.Provider>
  );
};

export const useFeedback = (): FeedbackContextValue => {
  const context = useContext(FeedbackContext);
  if (!context) {
    throw new Error('useFeedback must be used within FeedbackProvider.');
  }
  return context;
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  toastWrapper: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 10000,
    alignItems: 'center',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    maxWidth: 340,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    shadowColor: '#0B160F',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 10,
  },
  toastText: {
    flexShrink: 1,
    marginLeft: 9,
    color: '#ffffff',
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: 'Poppins-Medium',
  },
  dialogRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 28, 19, 0.52)',
  },
  dialog: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    borderRadius: 26,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 20,
    backgroundColor: '#ffffff',
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 16,
  },
  dialogIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
    backgroundColor: '#eaf7ed',
    borderWidth: 1,
    borderColor: 'rgba(37, 139, 62, 0.16)',
  },
  dialogAccentBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(37, 139, 62, 0.25)',
    marginBottom: 14,
  },
  dialogTitle: {
    color: '#1A632C',
    fontSize: 18,
    lineHeight: 25,
    fontFamily: 'Poppins-Bold',
    textAlign: 'center',
  },
  dialogMessage: {
    marginTop: 8,
    color: '#68756b',
    fontSize: 13,
    lineHeight: 20,
    fontFamily: 'Poppins-Regular',
    textAlign: 'center',
  },
  dialogButton: {
    width: '100%',
    marginTop: 22,
    paddingHorizontal: 24,
    paddingVertical: 13,
    borderRadius: 15,
    alignItems: 'center',
    backgroundColor: '#258B3E',
    shadowColor: '#258B3E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 5,
  },
  dialogButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontFamily: 'Poppins-Bold',
  },
});
