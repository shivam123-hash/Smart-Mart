import React, { useEffect, useRef } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { StyleSheet, Image, Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ImagePath from '../../../shared/constants/ImagePath';
import { useAuth } from '../context/AuthContext';

const SplashScreen = ({ navigation }: any) => {
    const insets = useSafeAreaInsets();
    const { restore } = useAuth();
    const moveAnim = useRef(new Animated.Value(0)).current;
    const fadeAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        let mounted = true;
        Animated.sequence([
            Animated.delay(500), // wait half a second before starting
            Animated.parallel([
                Animated.timing(moveAnim, {
                    toValue: -102, // Move the image to the left
                    duration: 800,
                    useNativeDriver: true,
                }),
                Animated.timing(fadeAnim, {
                    toValue: 1, // Fade in the text
                    duration: 800,
                    useNativeDriver: true,
                }),
            ]),
        ]).start();

        const minSplashDelay = new Promise<void>((resolve) => {
            setTimeout(resolve, 1500);
        });
        const restoreWithCap = Promise.race([
            restore().catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2200)),
        ]);

        Promise.all([restoreWithCap, minSplashDelay]).then(([restoredUser]) => {
            if (!mounted) {
                return;
            }
            if (restoredUser?.role === 'customer') {
                navigation.replace('MainNavigation');
            } else if (restoredUser?.role === 'delivery') {
                navigation.replace('DeliveryNavigation');
            } else {
                navigation.replace('OnBoardingScreen');
            }
        });

        return () => {
            mounted = false;
        };
    }, [navigation, moveAnim, fadeAnim, restore]);

    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            <Image
                source={ImagePath.DownImage}
                style={styles.topLeftImage}
                resizeMode="contain"
            />

            <Animated.View style={[styles.logoWrapper, { transform: [{ translateX: moveAnim }] }]}>
                <Image
                    source={ImagePath.AppIcon}
                    style={styles.centerImage}
                    resizeMode="contain"
                />
                <Animated.View style={[styles.textContainer, { opacity: fadeAnim }]}>
                    <LocalizedText
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                        style={styles.logoText}
                    >
                        martMartKart
                    </LocalizedText>
                </Animated.View>
            </Animated.View>

            <Image
                source={ImagePath.Snacks}
                style={styles.bottomRightImage}
                resizeMode="contain"
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        // backgroundColor: '#ffffff',
        justifyContent: 'center',
        alignItems: 'center',
    },
    topLeftImage: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: 200,
        height: 280,
    },
    logoWrapper: {
        width: 150,
        height: 150,
        justifyContent: 'center',
        alignItems: 'center',
        flexDirection: 'row',
    },
    centerImage: {
        width: 150,
        height: 150,
    },
    textContainer: {
        position: 'absolute',
        left: 130,
        width: 245,
        top: 108,
    },
    logoText: {
        fontSize: 28,
        fontFamily: 'Poppins-Bold',
        color: '#1A632Cff',
    },
    bottomRightImage: {
        position: 'absolute',
        bottom: 20,
        width: 200,
        height: 250,
    },
});

export default SplashScreen;
