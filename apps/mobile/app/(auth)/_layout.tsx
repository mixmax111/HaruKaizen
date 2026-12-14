import React from 'react';
import { Stack } from 'expo-router';

const TypedStack: any = Stack;

export default function AuthLayout() {
  return (
    <TypedStack initialRouteName="welcome" screenOptions={{ headerShown: false }}>
      <TypedStack.Screen name="welcome" options={{ headerShown: false }} />
      <TypedStack.Screen name="login" options={{ headerShown: false }} />
      <TypedStack.Screen name="register" options={{ headerShown: false }} />
    </TypedStack>
  );
}

