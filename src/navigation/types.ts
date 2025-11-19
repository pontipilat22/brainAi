import { NavigatorScreenParams } from '@react-navigation/native';

export type RootStackParamList = {
  Main: NavigatorScreenParams<MainTabParamList>;
  NoteEditor: { noteId?: string };
};

export type MainTabParamList = {
  Notes: undefined;
  Graph: undefined;
};
