import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export default function GraphScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.text}>График</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  text: {
    fontSize: 24,
  },
});
