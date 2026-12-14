import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export interface ZenIconProps {
  color?: string;
  size?: number;
  strokeWidth?: number;
}

const DEFAULT_COLOR = '#1F2924';
const DEFAULT_SIZE = 20;
const DEFAULT_STROKE = 1.85;

export function HomeIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3.5 10.5L12 3.5L20.5 10.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M5.5 9.5V19C5.5 20.1046 6.39543 21 7.5 21H16.5C17.6046 21 18.5 20.1046 18.5 19V9.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M9.5 21V15.5C9.5 14.1193 10.6193 13 12 13C13.3807 13 14.5 14.1193 14.5 15.5V21"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function DumbbellIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7 12H17"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Rect
        x="4.5"
        y="7.5"
        width="2.5"
        height="9"
        rx="1.25"
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Rect
        x="17"
        y="7.5"
        width="2.5"
        height="9"
        rx="1.25"
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M2.25 9.5V14.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Path
        d="M21.75 9.5V14.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function LeafIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 20C6.5 20 3.5 16.8 3.5 12.2C3.5 7.4 7.8 4.4 19.5 3.5C18.6 15.2 15.6 20 11 20Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M3.5 20.5C6.5 16.2 10.2 12.5 14.5 9.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function CameraIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M14.5 4.5H9.5L7.8 6.8H4.8C3.52975 6.8 2.5 7.82975 2.5 9.1V17.7C2.5 18.9703 3.52975 20 4.8 20H19.2C20.4703 20 21.5 18.9703 21.5 17.7V9.1C21.5 7.82975 20.4703 6.8 19.2 6.8H16.2L14.5 4.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle
        cx="12"
        cy="13.2"
        r="3.4"
        stroke={color}
        strokeWidth={strokeWidth}
      />
    </Svg>
  );
}

export function UserIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle
        cx="12"
        cy="8.2"
        r="3.8"
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M4.8 20C5.8 16.4 8.6 14.5 12 14.5C15.4 14.5 18.2 16.4 19.2 20"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function SunIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle
        cx="12"
        cy="12"
        r="4"
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M12 2.8V4.6M12 19.4V21.2M4.9 4.9L6.2 6.2M17.8 17.8L19.1 19.1M2.8 12H4.6M19.4 12H21.2M4.9 19.1L6.2 17.8M17.8 6.2L19.1 4.9"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function MoonIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20.2 14.6C19.1 15.05 17.85 15.3 16.5 15.3C11.6 15.3 7.7 11.4 7.7 6.5C7.7 5.15 7.95 3.9 8.4 2.8C4.85 4.05 2.5 7.4 2.5 11.35C2.5 16.4 6.6 20.5 11.65 20.5C15.6 20.5 18.95 18.15 20.2 14.6Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function RefreshIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19.8 10.5C19.05 6.85 15.85 4.2 12 4.2C9.2 4.2 6.75 5.6 5.3 7.75"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Path
        d="M4.2 4.5V8.2H7.9"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M4.2 13.5C4.95 17.15 8.15 19.8 12 19.8C14.8 19.8 17.25 18.4 18.7 16.25"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Path
        d="M19.8 19.5V15.8H16.1"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SparklesIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3L13.7 8.1L18.8 9.8L13.7 11.5L12 16.6L10.3 11.5L5.2 9.8L10.3 8.1L12 3Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M19 15.5L19.8 17.7L22 18.5L19.8 19.3L19 21.5L18.2 19.3L16 18.5L18.2 17.7L19 15.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M5 3.5L5.55 4.95L7 5.5L5.55 6.05L5 7.5L4.45 6.05L3 5.5L4.45 4.95L5 3.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SakuraIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 10.5C12 7.5 9.8 4.2 12 2.5C14.2 4.2 12 7.5 12 10.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M13.4 11.5C16.3 10.5 19.9 10.9 21.3 13.4C18.8 15.1 16.2 13.1 13.4 11.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12.9 13.2C14.9 15.4 16.6 18.9 14.5 21C12.2 19.7 12.7 16.2 12.9 13.2Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M11.1 13.2C11.3 16.2 11.8 19.7 9.5 21C7.4 18.9 9.1 15.4 11.1 13.2Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M10.6 11.5C7.8 13.1 5.2 15.1 2.7 13.4C4.1 10.9 7.7 10.5 10.6 11.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="12" cy="12" r="1.4" fill={color} />
    </Svg>
  );
}

export function FlameIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12.3 3C12.3 3 17.5 6.8 17.5 12.4C17.5 16.4 15.1 20 12 20C8.9 20 6.5 16.9 6.5 13.2C6.5 10.6 7.8 8.3 9.2 6.8C9.2 9.1 10.8 10.1 10.8 10.1C10.8 7.5 12.3 3 12.3 3Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ScaleIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x="4"
        y="4"
        width="16"
        height="16"
        rx="4"
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M8.5 10.5C9.4 9.1 10.6 8.4 12 8.4C13.4 8.4 14.6 9.1 15.5 10.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Path
        d="M12 12.2L13.7 9.6"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function ShieldCheckIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.5L18.5 6.2V11.6C18.5 15.9 15.7 19.3 12 20.6C8.3 19.3 5.5 15.9 5.5 11.6V6.2L12 3.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M9.3 12L11.2 13.9L14.8 10.2"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SettingsIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle
        cx="12"
        cy="12"
        r="3"
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M12 3.5V5.5M12 18.5V20.5M5.99 5.99L7.4 7.4M16.6 16.6L18.01 18.01M3.5 12H5.5M18.5 12H20.5M5.99 18.01L7.4 16.6M16.6 7.4L18.01 5.99"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function StarIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
  filled = false,
}: ZenIconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.4L14.65 8.77L20.58 9.63L16.29 13.81L17.3 19.72L12 16.93L6.7 19.72L7.71 13.81L3.42 9.63L9.35 8.77L12 3.4Z"
        fill={filled ? color : 'none'}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CopyIcon({
  color = DEFAULT_COLOR,
  size = DEFAULT_SIZE,
  strokeWidth = DEFAULT_STROKE,
}: ZenIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x="8.5"
        y="8.5"
        width="11"
        height="11"
        rx="2.5"
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M5.5 15.5H5C3.89543 15.5 3 14.6046 3 13.5V5C3 3.89543 3.89543 3 5 3H13.5C14.6046 3 15.5 3.89543 15.5 5V5.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}
