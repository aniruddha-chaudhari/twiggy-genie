/// <reference types="vite/client" />
import 'react';

declare module 'react' {
  // Lets a style prop set the CSS variable that moves the scooter in OrderTracker.
  interface CSSProperties { '--progress'?: number }
}
