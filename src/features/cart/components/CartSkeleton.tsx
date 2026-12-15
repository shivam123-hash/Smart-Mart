import React, { useEffect, useRef } from 'react';
import { Animated, DimensionValue, Easing, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

type SkeletonBoxProps = {
    width?: DimensionValue;
    height?: number;
    radius?: number;
    style?: StyleProp<ViewStyle>;
};

/** A grey placeholder block that gently pulses while content loads. */
export const SkeletonBox = ({ width = '100%', height = 14, radius = 8, style }: SkeletonBoxProps) => {
    const pulse = useRef(new Animated.Value(0.45)).current;

    useEffect(() => {
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(pulse, {
                    toValue: 1,
                    duration: 750,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
                Animated.timing(pulse, {
                    toValue: 0.45,
                    duration: 750,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
            ]),
        );
        loop.start();
        return () => loop.stop();
    }, [pulse]);

    return (
        <Animated.View
            style={[
                { width, height, borderRadius: radius, backgroundColor: '#e6ebe7', opacity: pulse },
                style,
            ]}
        />
    );
};

const ItemSkeleton = () => (
    <View style={styles.item}>
        <SkeletonBox width={72} height={72} radius={12} />
        <View style={styles.itemInfo}>
            <SkeletonBox width="80%" height={14} />
            <SkeletonBox width="45%" height={12} style={styles.gapSm} />
            <SkeletonBox width="35%" height={16} style={styles.gapSm} />
        </View>
        <View style={styles.itemActions}>
            <SkeletonBox width={18} height={18} radius={9} />
            <SkeletonBox width={92} height={34} radius={17} />
        </View>
    </View>
);

/** Full-screen placeholder shown while the cart loads for the first time. */
export const CartSkeleton = () => (
    <View
        style={styles.root}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Loading your cart"
    >
        <View style={styles.storeRow}>
            <SkeletonBox width={16} height={16} radius={8} />
            <SkeletonBox width={140} height={14} />
        </View>

        <ItemSkeleton />
        <ItemSkeleton />
        <ItemSkeleton />

        <View style={styles.card}>
            <SkeletonBox width="40%" height={14} />
            <SkeletonBox width="85%" height={12} style={styles.gapMd} />
            <View style={styles.pillRow}>
                <SkeletonBox height={40} radius={12} style={styles.pill} />
                <SkeletonBox height={40} radius={12} style={styles.pill} />
            </View>
        </View>

        <View style={styles.card}>
            <SkeletonBox width="35%" height={16} />
            {[0, 1, 2].map((row) => (
                <View key={row} style={styles.billRow}>
                    <SkeletonBox width="40%" height={12} />
                    <SkeletonBox width={56} height={12} />
                </View>
            ))}
        </View>
    </View>
);

const styles = StyleSheet.create({
    root: {
        paddingHorizontal: 16,
        paddingTop: 16,
    },
    storeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 12,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#ffffff',
        borderRadius: 16,
        padding: 12,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: '#f0f2f5',
    },
    itemInfo: {
        flex: 1,
        marginLeft: 12,
    },
    itemActions: {
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        alignSelf: 'stretch',
        paddingLeft: 8,
    },
    gapSm: {
        marginTop: 8,
    },
    gapMd: {
        marginTop: 12,
    },
    card: {
        backgroundColor: '#f8faf9',
        borderRadius: 16,
        padding: 16,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: '#edf2ee',
    },
    pillRow: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 14,
    },
    pill: {
        flex: 1,
    },
    billRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 14,
    },
});