const React = require('react');
const { View, Text, ScrollView } = require('react-native');

const Animated = {
  View,
  Text,
  ScrollView,
  createAnimatedComponent: (Component) => {
    const Wrapped = React.forwardRef((props, ref) =>
      React.createElement(Component, { ...props, ref })
    );
    Wrapped.displayName = `Animated(${Component?.displayName || Component?.name || 'Component'})`;
    return Wrapped;
  },
};

module.exports = {
  __esModule: true,
  default: Animated,
  ...Animated,
  Easing: {
    ease: (t) => t,
    cubic: (t) => t,
    inOut: (fn) => fn,
    out: (fn) => fn,
  },
  useReducedMotion: () => true,
  useSharedValue: (initial) => ({ value: initial }),
  useAnimatedStyle: (fn) => (typeof fn === 'function' ? fn() : {}),
  withSpring: (value) => value,
  withTiming: (value) => value,
  withDelay: (_delay, value) => value,
  withRepeat: (value) => value,
  withSequence: (...values) => values[values.length - 1],
};
