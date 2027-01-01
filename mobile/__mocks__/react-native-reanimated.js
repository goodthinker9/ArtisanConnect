const React = require('react');

const createHost = (name) => {
  const Host = React.forwardRef((props, ref) =>
    React.createElement(name, { ...props, ref })
  );
  Host.displayName = `Animated(${name})`;
  return Host;
};

const Animated = {
  View: createHost('View'),
  Text: createHost('Text'),
  ScrollView: createHost('ScrollView'),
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
  cancelAnimation: () => {},
};
