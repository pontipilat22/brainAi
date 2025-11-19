import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  Alert,
  Animated,
  PanResponder,
  Dimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';


const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  links: string[];
  folderId: string | null; // null = корневая папка
  color: string; // Цвет заметки для графа
}

interface Folder {
  id: string;
  name: string;
  parentId: string | null; // null = корневая папка
  createdAt: number;
}

type Screen = 'notes' | 'editor' | 'graph';

const STORAGE_KEY = '@brainai_notes';
const FOLDERS_KEY = '@brainai_folders';

// Компонент анимированного импульса по линии
const AnimatedPulse = React.memo(({ x1, y1, x2, y2, delay }: { x1: number, y1: number, x2: number, y2: number, delay: number }) => {
  const progress = useRef(new Animated.Value(0)).current;
  const randomPause = useRef(Math.random() * 1000 + 1000).current; // 1-2 сек, фиксированная при создании

  useEffect(() => {
    // Задержка перед началом анимации
    const timeout = setTimeout(() => {
      // Бесконечная циклическая анимация
      Animated.loop(
        Animated.sequence([
          Animated.timing(progress, {
            toValue: 1,
            duration: 2500, // 2.5 секунды на прохождение всей линии
            useNativeDriver: true,
          }),
          Animated.delay(randomPause), // Пауза между импульсами
        ])
      ).start();
    }, delay);

    return () => {
      clearTimeout(timeout);
      progress.stopAnimation();
    };
  }, []);

  // Вычисляем позицию импульса вдоль линии
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [x1, x2],
  });

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [y1, y2],
  });

  // Эффект затухания в начале и конце
  const opacity = progress.interpolate({
    inputRange: [0, 0.1, 0.9, 1],
    outputRange: [0, 0.8, 0.8, 0],
  });

  const scale = progress.interpolate({
    inputRange: [0, 0.1, 0.5, 0.9, 1],
    outputRange: [0.5, 1, 1.2, 1, 0.5],
  });

  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#3B82F6',
        opacity,
        transform: [
          { translateX },
          { translateY },
          { translateX: -3 }, // Центрируем (половина ширины)
          { translateY: -3 }, // Центрируем (половина высоты)
          { scale },
        ],
        shadowColor: '#3B82F6',
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.8,
        shadowRadius: 4,
        elevation: 5,
      }}
    />
  );
});

// Интерактивный граф с масштабированием и перемещением
function InteractiveGraph({ notes, onNodePress }: { notes: Note[], onNodePress: (note: Note) => void }) {
  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const scale = useRef(new Animated.Value(1)).current;
  const baseScale = useRef(1);

  // Сортируем заметки по времени создания (самая старая первая) для графа
  const sortedNotes = [...notes].sort((a, b) => a.createdAt - b.createdAt);

  // Позиции узлов - центрируем в увеличенном canvas
  const centerX = SCREEN_WIDTH * 1.5;
  const centerY = SCREEN_HEIGHT * 1.5;
  // Динамический радиус в зависимости от количества заметок
  const baseRadius = Math.min(SCREEN_WIDTH, SCREEN_HEIGHT) * 0.5;
  const radius = sortedNotes.length > 20 ? baseRadius * 4 : sortedNotes.length > 10 ? baseRadius * 2.5 : baseRadius;

  // Инициализируем позиции узлов (один раз при монтировании или изменении notes)
  const initialPositions = sortedNotes.map((note, index) => {
    if (index === 0) {
      // Первая заметка (самая старая) всегда в центре
      return {
        id: note.id,
        title: note.title,
        x: centerX,
        y: centerY,
        links: note.links,
      };
    } else {
      // Остальные заметки - по кругу вокруг первой
      const angle = ((index - 1) / (sortedNotes.length - 1)) * 2 * Math.PI;
      return {
        id: note.id,
        title: note.title,
        x: centerX + radius * Math.cos(angle),
        y: centerY + radius * Math.sin(angle),
        links: note.links,
      };
    }
  });

  const [nodePositions, setNodePositions] = useState(initialPositions);
  const nodeVelocities = useRef<Map<string, {vx: number, vy: number}>>(new Map());
  const physicsEnabled = useRef(true);
  const stableFrames = useRef(0);

  // Обновляем позиции при изменении количества заметок
  useEffect(() => {
    const newPositions = sortedNotes.map((note, index) => {
      // Проверяем, есть ли уже позиция для этой заметки
      const existingPos = nodePositions.find(p => p.id === note.id);
      if (existingPos) {
        return { ...existingPos, title: note.title, links: note.links };
      }
      // Новая заметка - даем ей позицию
      if (index === 0) {
        // Первая заметка (самая старая) - в центре
        return {
          id: note.id,
          title: note.title,
          x: centerX,
          y: centerY,
          links: note.links,
        };
      } else {
        // Остальные - по кругу
        const angle = ((index - 1) / (sortedNotes.length - 1)) * 2 * Math.PI;
        return {
          id: note.id,
          title: note.title,
          x: centerX + radius * Math.cos(angle),
          y: centerY + radius * Math.sin(angle),
          links: note.links,
        };
      }
    });
    setNodePositions(newPositions);
    // Очищаем скорости при изменении заметок
    nodeVelocities.current.clear();
    // Возобновляем физику
    physicsEnabled.current = true;
    stableFrames.current = 0;
  }, [sortedNotes.length]);

  // Связи - только валидные
  // Вычисляем радиус круга для каждой заметки
  const getCircleRadius = (noteId: string) => {
    const fullNote = sortedNotes.find(n => n.id === noteId);
    const contentLength = fullNote ? fullNote.content.length : 0;
    const minSize = 20;
    const maxSize = 100;
    const circleSize = Math.min(maxSize, minSize + Math.floor(contentLength / 20));
    return circleSize / 2;
  };

  const connections: Array<{x1: number, y1: number, x2: number, y2: number}> = [];
  sortedNotes.forEach((note) => {
    const sourcePos = nodePositions.find(p => p.id === note.id);
    if (!sourcePos) return;

    note.links.forEach(linkId => {
      const targetNote = sortedNotes.find(n => n.id === linkId);
      const targetPos = nodePositions.find(p => p.id === linkId);

      if (targetNote && targetPos && targetNote.id !== note.id) {
        // Вычисляем радиусы обоих кружков
        const sourceRadius = getCircleRadius(note.id);
        const targetRadius = getCircleRadius(linkId);

        // Вектор от источника к цели
        const dx = targetPos.x - sourcePos.x;
        const dy = targetPos.y - sourcePos.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance > 0) {
          // Нормализованный вектор
          const nx = dx / distance;
          const ny = dy / distance;

          // Укорачиваем линию с обеих сторон на радиусы кружков
          const x1 = sourcePos.x + nx * sourceRadius;
          const y1 = sourcePos.y + ny * sourceRadius;
          const x2 = targetPos.x - nx * targetRadius;
          const y2 = targetPos.y - ny * targetRadius;

          connections.push({ x1, y1, x2, y2 });
        }
      }
    });
  });

  // Храним состояние drag узла
  const draggedNodeId = useRef<string | null>(null);
  const [currentlyDraggingId, setCurrentlyDraggingId] = useState<string | null>(null);
  const dragStartPositions = useRef<Map<string, {x: number, y: number}>>(new Map());
  const dragStartTouch = useRef<{x: number, y: number} | null>(null);
  const isDraggingActive = useRef<boolean>(false);

  // Простой PanResponder для pan (1 палец)
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => {
        // Активируем только если не драгаем узел
        return !draggedNodeId.current;
      },
      onMoveShouldSetPanResponder: () => {
        // НЕ активируем если драгаем узел
        return !draggedNodeId.current;
      },
      onPanResponderGrant: () => {
        // Не активируем если уже идет drag узла
        if (draggedNodeId.current) return;

        // Начало pan (перемещение)
        pan.setOffset({
          x: (pan.x as any)._value,
          y: (pan.y as any)._value
        });
      },
      onPanResponderMove: (evt, gestureState) => {
        // Не двигаем граф если идет drag узла
        if (draggedNodeId.current) return;

        // Pan (перемещение одним пальцем)
        Animated.event(
          [null, { dx: pan.x, dy: pan.y }],
          { useNativeDriver: false }
        )(evt, gestureState);
      },
      onPanResponderRelease: () => {
        pan.flattenOffset();
      }
    })
  ).current;

  // Функции для кнопок масштаба
  const zoomIn = () => {
    const currentScale = (scale as any)._value;
    const newScale = Math.min(currentScale * 1.3, 5); // Увеличиваем на 30%, максимум 5x

    // Масштабируем к центру экрана
    const centerX = SCREEN_WIDTH / 2;
    const centerY = SCREEN_HEIGHT / 2;
    const currentPanX = (pan.x as any)._value;
    const currentPanY = (pan.y as any)._value;

    const worldX = (centerX - currentPanX) / currentScale;
    const worldY = (centerY - currentPanY) / currentScale;

    const newPanX = centerX - worldX * newScale;
    const newPanY = centerY - worldY * newScale;

    Animated.parallel([
      Animated.spring(scale, { toValue: newScale, useNativeDriver: false, speed: 20 }),
      Animated.spring(pan.x, { toValue: newPanX, useNativeDriver: false, speed: 20 }),
      Animated.spring(pan.y, { toValue: newPanY, useNativeDriver: false, speed: 20 })
    ]).start();
    baseScale.current = newScale;
  };

  const zoomOut = () => {
    const currentScale = (scale as any)._value;
    const newScale = Math.max(currentScale / 1.3, 0.01); // Уменьшаем на 30%, минимум 0.01x

    // Масштабируем к центру экрана
    const centerX = SCREEN_WIDTH / 2;
    const centerY = SCREEN_HEIGHT / 2;
    const currentPanX = (pan.x as any)._value;
    const currentPanY = (pan.y as any)._value;

    const worldX = (centerX - currentPanX) / currentScale;
    const worldY = (centerY - currentPanY) / currentScale;

    const newPanX = centerX - worldX * newScale;
    const newPanY = centerY - worldY * newScale;

    Animated.parallel([
      Animated.spring(scale, { toValue: newScale, useNativeDriver: false, speed: 20 }),
      Animated.spring(pan.x, { toValue: newPanX, useNativeDriver: false, speed: 20 }),
      Animated.spring(pan.y, { toValue: newPanY, useNativeDriver: false, speed: 20 })
    ]).start();
    baseScale.current = newScale;
  };

  const totalConnections = connections.length;

  // Магнитное притяжение - узлы автоматически подтягиваются друг к другу
  useEffect(() => {
    const interval = setInterval(() => {
      if (isDraggingActive.current) return; // Не применяем во время drag
      if (!physicsEnabled.current) return; // Физика отключена - граф стабилизировался

      setNodePositions(prev => {
        const idealDistance = 200; // Идеальное расстояние между связанными узлами
        const minDistance = 120; // Минимальное расстояние (для отталкивания)
        const pullStrength = 0.02; // Сила притяжения (слабее)
        const velocityDamping = 0.7; // Затухание скорости
        const maxVelocity = 5; // Максимальная скорость
        const stopThreshold = 0.01; // Порог остановки

        let totalMovement = 0;

        const newPositions = prev.map(node => {
          let forceX = 0;
          let forceY = 0;

          // Притяжение к связанным узлам
          node.links.forEach(linkId => {
            const linkedNode = prev.find(n => n.id === linkId);
            if (!linkedNode) return;

            const dx = linkedNode.x - node.x;
            const dy = linkedNode.y - node.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            // Если расстояние больше идеального - притягиваем
            if (distance > idealDistance) {
              const pullForce = (distance - idealDistance) * pullStrength;
              forceX += (dx / distance) * pullForce;
              forceY += (dy / distance) * pullForce;
            }
          });

          // Обратные связи - узлы которые ссылаются на этот
          prev.forEach(otherNode => {
            if (otherNode.id === node.id) return;
            if (!otherNode.links.includes(node.id)) return;

            const dx = otherNode.x - node.x;
            const dy = otherNode.y - node.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            // Если расстояние больше идеального - притягиваем
            if (distance > idealDistance) {
              const pullForce = (distance - idealDistance) * pullStrength;
              forceX += (dx / distance) * pullForce;
              forceY += (dy / distance) * pullForce;
            }
          });

          // Отталкивание от ВСЕХ узлов (не только близких)
          prev.forEach(otherNode => {
            if (otherNode.id === node.id) return;

            const dx = node.x - otherNode.x;
            const dy = node.y - otherNode.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance > 0 && distance < minDistance * 1.5) {
              if (distance < minDistance) {
                // Сильное отталкивание для очень близких узлов
                const pushForce = (minDistance - distance) * 0.4;
                forceX += (dx / distance) * pushForce;
                forceY += (dy / distance) * pushForce;
              } else {
                // Слабое отталкивание для средних расстояний
                const pushForce = (minDistance * 1.5 - distance) * 0.1;
                forceX += (dx / distance) * pushForce;
                forceY += (dy / distance) * pushForce;
              }
            }
          });

          // Получаем текущую скорость или создаем новую
          const currentVelocity = nodeVelocities.current.get(node.id) || { vx: 0, vy: 0 };

          // Обновляем скорость с учетом сил
          let newVx = currentVelocity.vx + forceX;
          let newVy = currentVelocity.vy + forceY;

          // Применяем затухание скорости
          newVx *= velocityDamping;
          newVy *= velocityDamping;

          // Ограничиваем максимальную скорость
          const speed = Math.sqrt(newVx * newVx + newVy * newVy);
          if (speed > maxVelocity) {
            newVx = (newVx / speed) * maxVelocity;
            newVy = (newVy / speed) * maxVelocity;
          }

          // Останавливаем если скорость слишком мала
          if (Math.abs(newVx) < stopThreshold) newVx = 0;
          if (Math.abs(newVy) < stopThreshold) newVy = 0;

          // Сохраняем скорость
          nodeVelocities.current.set(node.id, { vx: newVx, vy: newVy });

          totalMovement += Math.abs(newVx) + Math.abs(newVy);

          // Применяем скорость к позиции
          if (newVx !== 0 || newVy !== 0) {
            return {
              ...node,
              x: node.x + newVx,
              y: node.y + newVy,
            };
          }

          return node;
        });

        // Возвращаем обновленные позиции только если есть движение
        if (totalMovement < 0.1) {
          stableFrames.current++;
          // Если граф стабилен 30 кадров подряд (3 сек) - отключаем физику
          if (stableFrames.current > 30) {
            physicsEnabled.current = false;
          }
          return prev;
        } else {
          stableFrames.current = 0; // Сбрасываем счетчик если есть движение
          return newPositions;
        }
      });
    }, 100); // Обновление каждые 100ms (в 2 раза реже для производительности)

    return () => clearInterval(interval);
  }, []);

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>График связей</Text>
        <TouchableOpacity
          onPress={() => {
            // Вычисляем границы всех узлов
            if (nodePositions.length === 0) return;

            let minX = nodePositions[0].x;
            let maxX = nodePositions[0].x;
            let minY = nodePositions[0].y;
            let maxY = nodePositions[0].y;

            nodePositions.forEach(node => {
              if (node.x < minX) minX = node.x;
              if (node.x > maxX) maxX = node.x;
              if (node.y < minY) minY = node.y;
              if (node.y > maxY) maxY = node.y;
            });

            // Размер области с узлами
            const contentWidth = maxX - minX + 200; // +200 для отступов
            const contentHeight = maxY - minY + 200;

            // Вычисляем масштаб чтобы все вместилось
            const scaleX = SCREEN_WIDTH / contentWidth;
            const scaleY = SCREEN_HEIGHT / contentHeight;
            const targetScale = Math.min(scaleX, scaleY, 1) * 0.9; // 0.9 для небольших отступов

            // Центр области с узлами
            const centerX = (minX + maxX) / 2;
            const centerY = (minY + maxY) / 2;

            // Позиция для центрирования
            const targetPanX = SCREEN_WIDTH / 2 - centerX * targetScale;
            const targetPanY = SCREEN_HEIGHT / 2 - centerY * targetScale;

            Animated.parallel([
              Animated.spring(pan.x, { toValue: targetPanX, useNativeDriver: false }),
              Animated.spring(pan.y, { toValue: targetPanY, useNativeDriver: false }),
              Animated.spring(scale, { toValue: targetScale, useNativeDriver: false })
            ]).start();
            baseScale.current = targetScale;
          }}
        >
          <Text style={styles.resetButton}>⟲ Показать всё</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.statsBox}>
        <Text style={styles.statsText}>
          Заметок: {notes.length} · Связей: {totalConnections}
        </Text>
        <Text style={styles.statsHint}>
          Одним пальцем - перемещение · Кнопки справа - масштаб
        </Text>
      </View>

      <View style={styles.graphContainer} {...panResponder.panHandlers}>
        {/* Фон с точечной сеткой */}
        <View style={styles.dottedBackground}>
          {Array.from({ length: 50 }).map((_, rowIndex) => (
            <View key={rowIndex} style={styles.dottedRow}>
              {Array.from({ length: 30 }).map((_, colIndex) => (
                <View key={colIndex} style={styles.dot} />
              ))}
            </View>
          ))}
        </View>

        <Animated.View
          style={[
            styles.graphCanvas,
            {
              transform: [
                { translateX: pan.x },
                { translateY: pan.y },
                { scale: scale }
              ]
            }
          ]}
        >
            {/* Линии связей */}
            {connections.map((conn, index) => {
            const length = Math.sqrt(
              Math.pow(conn.x2 - conn.x1, 2) + Math.pow(conn.y2 - conn.y1, 2)
            );
            const angle = Math.atan2(conn.y2 - conn.y1, conn.x2 - conn.x1);
            const angleDeg = angle * (180 / Math.PI);

            // Центрируем линию между двумя точками
            const centerX = (conn.x1 + conn.x2) / 2;
            const centerY = (conn.y1 + conn.y2) / 2;

            return (
              <View key={`line-${index}`}>
                {/* Статичная линия */}
                <View
                  style={{
                    position: 'absolute',
                    left: centerX - length / 2,
                    top: centerY - 1,
                    width: length,
                    height: 1,
                    backgroundColor: '#ccc',
                    opacity: 0.2,
                    transform: [{ rotate: `${angleDeg}deg` }],
                  }}
                />
                {/* Анимированный импульс (показываем только каждую 5-ю для производительности) */}
                {index % 5 === 0 && (
                  <AnimatedPulse
                    x1={conn.x1}
                    y1={conn.y1}
                    x2={conn.x2}
                    y2={conn.y2}
                    delay={index * 100}
                  />
                )}
              </View>
            );
          })}

          {/* Узлы */}
          {nodePositions.map((node) => {
            // Проверяем валидные связи
            const validLinks = node.links.filter(linkId =>
              sortedNotes.some(n => n.id === linkId && n.id !== node.id)
            );
            const hasConnections = validLinks.length > 0;

            const isDragging = currentlyDraggingId === node.id;

            // Находим полную заметку для расчета размера
            const fullNote = sortedNotes.find(n => n.id === node.id);
            const contentLength = fullNote ? fullNote.content.length : 0;
            const noteColor = fullNote ? fullNote.color : '#9CA3AF';

            // Размер круга зависит от длины контента (от 20px до 100px)
            const minSize = 20;
            const maxSize = 100;
            const circleSize = Math.min(maxSize, minSize + Math.floor(contentLength / 20));
            const circleRadius = circleSize / 2;

            // Высота текста: fontSize (12) + marginBottom (8) = 20px
            const textHeight = 20;

            return (
              <View
                key={node.id}
                style={{
                  position: 'absolute',
                  // Позиция для центра круга - круг будет ТОЧНО в node.x, node.y
                  left: node.x,
                  top: node.y,
                }}
              >
                {/* Текст заголовка над кругом - абсолютно позиционируем */}
                <Text
                  style={[
                    styles.graphNodeTitle,
                    (hasConnections || isDragging) && { color: '#007AFF' },
                    {
                      position: 'absolute',
                      left: -60, // Центрируем текст (maxWidth 120 / 2)
                      top: -(textHeight + circleRadius), // Над кругом
                      width: 120,
                      textAlign: 'center',
                    }
                  ]}
                  numberOfLines={1}
                >
                  {node.title}
                </Text>

                {/* Круг - центрируем относительно точки node.x, node.y */}
                <View
                  style={[
                    styles.graphNodeCircle,
                    isDragging && styles.graphNodeDragging,
                    {
                      position: 'absolute',
                      left: -circleRadius,
                      top: -circleRadius,
                      width: circleSize,
                      height: circleSize,
                      borderRadius: circleRadius,
                      backgroundColor: isDragging ? '#333' : noteColor,
                    }
                  ]}
                  onStartShouldSetResponder={() => true}
                  onStartShouldSetResponderCapture={() => true}
                  onMoveShouldSetResponder={() => true}
                  onMoveShouldSetResponderCapture={() => true}
                  onResponderTerminationRequest={() => {
                    // Не отдаем управление пока драгаем узел
                    return !isDraggingActive.current;
                  }}
                  onResponderGrant={(evt) => {
                  draggedNodeId.current = node.id;
                  isDraggingActive.current = false;

                  const touch = evt.nativeEvent.touches[0];
                  if (touch) {
                    dragStartTouch.current = { x: touch.pageX, y: touch.pageY };
                  }

                  dragStartPositions.current.clear();
                  nodePositions.forEach(n => {
                    dragStartPositions.current.set(n.id, { x: n.x, y: n.y });
                  });

                  // Сбрасываем скорости при начале drag
                  nodeVelocities.current.clear();
                  // Возобновляем физику
                  physicsEnabled.current = true;
                  stableFrames.current = 0;
                }}
                onResponderMove={(evt) => {
                  if (draggedNodeId.current !== node.id) return;

                  const touch = evt.nativeEvent.touches[0];
                  if (!touch) return;

                  // Проверяем, переместился ли палец достаточно далеко для активации drag
                  if (!isDraggingActive.current && dragStartTouch.current) {
                    const dx = touch.pageX - dragStartTouch.current.x;
                    const dy = touch.pageY - dragStartTouch.current.y;
                    const distance = Math.sqrt(dx * dx + dy * dy);

                    // Если переместились меньше чем на 5 пикселей - это не drag, просто клик
                    if (distance < 5) return;

                    // Активируем drag
                    isDraggingActive.current = true;
                    setCurrentlyDraggingId(node.id);
                  }

                  // Если drag не активирован - не двигаем узлы
                  if (!isDraggingActive.current) return;

                  const currentScale = (scale as any)._value;
                  const currentPanX = (pan.x as any)._value;
                  const currentPanY = (pan.y as any)._value;

                  // Преобразуем координаты касания в координаты canvas
                  const canvasX = (touch.pageX - currentPanX) / currentScale;
                  const canvasY = (touch.pageY - currentPanY) / currentScale;

                  const startPos = dragStartPositions.current.get(node.id);
                  if (!startPos) return;

                  setNodePositions(prev => {
                    const draggedNode = prev.find(n => n.id === node.id);
                    if (!draggedNode) return prev;

                    // Находим ВСЮ группу связанных узлов с отслеживанием УРОВНЯ глубины
                    const nodeLevels = new Map<string, number>(); // nodeId -> depth level
                    const visited = new Set<string>();
                    const queue: Array<{id: string, level: number}> = [{id: node.id, level: 0}];

                    while (queue.length > 0) {
                      const current = queue.shift()!;
                      if (visited.has(current.id)) continue;
                      visited.add(current.id);
                      nodeLevels.set(current.id, current.level);

                      const currentNode = prev.find(n => n.id === current.id);
                      if (!currentNode) continue;

                      // Прямые связи - следующий уровень
                      currentNode.links.forEach(linkId => {
                        if (prev.some(n => n.id === linkId) && !visited.has(linkId)) {
                          queue.push({id: linkId, level: current.level + 1});
                        }
                      });

                      // Обратные связи - следующий уровень
                      prev.forEach(n => {
                        if (n.links.includes(current.id) && !visited.has(n.id)) {
                          queue.push({id: n.id, level: current.level + 1});
                        }
                      });
                    }

                    // Сначала вычисляем новые позиции
                    const newPositions = prev.map(n => {
                      const nStart = dragStartPositions.current.get(n.id);
                      if (!nStart) return n;

                      if (n.id === node.id) {
                        // Перемещаемый узел
                        return { ...n, x: canvasX, y: canvasY };
                      } else if (nodeLevels.has(n.id)) {
                        // Связанные узлы - притяжение зависит от уровня глубины
                        const level = nodeLevels.get(n.id)!;
                        const dx = canvasX - startPos.x;
                        const dy = canvasY - startPos.y;

                        // Текущая позиция узла (с учетом предыдущих движений)
                        const currentDx = n.x - nStart.x;
                        const currentDy = n.y - nStart.y;

                        // Коэффициент притяжения - чем дальше уровень, тем слабее
                        let pullStrength = 0.85; // Прямые связи (level 1) - сильное притяжение
                        if (level === 2) pullStrength = 0.55; // Второй уровень - среднее
                        else if (level >= 3) pullStrength = 0.30; // Дальние - слабое

                        // Новая позиция с "резиновым" эффектом
                        const targetDx = dx * pullStrength;
                        const targetDy = dy * pullStrength;

                        // Интерполяция между текущей и целевой позицией
                        const smoothness = 0.3;
                        const newDx = currentDx + (targetDx - currentDx) * smoothness;
                        const newDy = currentDy + (targetDy - currentDy) * smoothness;

                        return {
                          ...n,
                          x: nStart.x + newDx,
                          y: nStart.y + newDy,
                        };
                      }
                      return n;
                    });

                    // Применяем физику отталкивания между узлами во время drag
                    const minDistance = 120; // Минимальное расстояние между узлами
                    const repulsionStrength = 1.2;

                    return newPositions.map((n, idx) => {
                      let repulsionX = 0;
                      let repulsionY = 0;

                      // Проверяем расстояние до всех других узлов
                      newPositions.forEach((other, otherIdx) => {
                        if (idx === otherIdx) return;

                        const dx = n.x - other.x;
                        const dy = n.y - other.y;
                        const distance = Math.sqrt(dx * dx + dy * dy);

                        // Если узлы слишком близко - отталкиваем
                        if (distance < minDistance && distance > 0) {
                          const overlap = minDistance - distance;
                          const force = overlap / distance;

                          repulsionX += (dx * force * repulsionStrength);
                          repulsionY += (dy * force * repulsionStrength);
                        }
                      });

                      // Применяем силу отталкивания
                      if (repulsionX !== 0 || repulsionY !== 0) {
                        return {
                          ...n,
                          x: n.x + repulsionX,
                          y: n.y + repulsionY,
                        };
                      }

                      return n;
                    });
                  });
                }}
                onResponderRelease={() => {
                  const wasDragging = draggedNodeId.current === node.id && isDraggingActive.current;

                  draggedNodeId.current = null;
                  setCurrentlyDraggingId(null);
                  dragStartPositions.current.clear();
                  dragStartTouch.current = null;
                  isDraggingActive.current = false;

                  // Даем небольшой импульс скорости после отпускания
                  // Это создаст эффект "плавания" к финальной позиции
                  if (wasDragging) {
                    // Скорости уже очищены, физика сама доведет узлы до стабильного состояния
                  }

                  if (!wasDragging) {
                    // Был клик, а не drag
                    const note = sortedNotes.find(n => n.id === node.id);
                    if (note) onNodePress(note);
                  }
                }}
                />
              </View>
            );
          })}
          </Animated.View>

        {/* Кнопки масштаба - справа */}
        <View style={styles.zoomButtons}>
          <TouchableOpacity style={styles.zoomButton} onPress={zoomIn}>
            <Text style={styles.zoomButtonText}>+</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.zoomButton} onPress={zoomOut}>
            <Text style={styles.zoomButtonText}>−</Text>
          </TouchableOpacity>
        </View>
        </View>
      </View>
  );
}

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<Screen>('notes');
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [selectedColor, setSelectedColor] = useState('#9CA3AF');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedNotes, setSelectedNotes] = useState<string[]>([]);
  const [previewMode, setPreviewMode] = useState(false);
  const [showAutocomplete, setShowAutocomplete] = useState(false);
  const [autocompleteQuery, setAutocompleteQuery] = useState('');
  const [autocompletePosition, setAutocompletePosition] = useState(0);

  // Доступные цвета для заметок
  const availableColors = [
    '#9CA3AF', // Серый (по умолчанию)
    '#EF4444', // Красный
    '#F97316', // Оранжевый
    '#EAB308', // Желтый
    '#84CC16', // Лайм
    '#22C55E', // Зеленый
    '#10B981', // Изумрудный
    '#14B8A6', // Бирюзовый
    '#06B6D4', // Голубой
    '#3B82F6', // Синий
    '#6366F1', // Индиго
    '#8B5CF6', // Фиолетовый
    '#A855F7', // Пурпурный
    '#D946EF', // Фуксия
    '#EC4899', // Розовый
  ];

  // Загрузка заметок и папок
  useEffect(() => {
    loadNotes();
    loadFolders();
  }, []);

  const loadNotes = async () => {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      if (data) {
        const loadedNotes: Note[] = JSON.parse(data);

        // Миграция старых связей и добавление folderId, color для старых заметок
        const migratedNotes = loadedNotes.map(note => {
          const validLinks = note.links.filter(linkId => {
            // Проверяем, существует ли заметка с таким ID
            return loadedNotes.some(n => n.id === linkId);
          });

          return {
            ...note,
            links: validLinks,
            folderId: note.folderId !== undefined ? note.folderId : null, // Миграция старых заметок
            color: note.color || '#e5e5e5' // Цвет по умолчанию для старых заметок
          };
        });

        setNotes(migratedNotes);
      }
    } catch (error) {
      console.error('Error loading notes:', error);
    }
  };

  const loadFolders = async () => {
    try {
      const data = await AsyncStorage.getItem(FOLDERS_KEY);
      if (data) {
        const loadedFolders: Folder[] = JSON.parse(data);
        setFolders(loadedFolders);
      }
    } catch (error) {
      console.error('Error loading folders:', error);
    }
  };

  const saveFolders = async (newFolders: Folder[]) => {
    try {
      await AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(newFolders));
      setFolders(newFolders);
    } catch (error) {
      console.error('Error saving folders:', error);
    }
  };

  const clearAllData = () => {
    Alert.alert(
      'Удалить все данные?',
      'Все заметки, папки и связи будут удалены. Это действие нельзя отменить!',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить всё',
          style: 'destructive',
          onPress: async () => {
            try {
              await AsyncStorage.removeItem(STORAGE_KEY);
              await AsyncStorage.removeItem(FOLDERS_KEY);
              setNotes([]);
              setFolders([]);
              setCurrentFolderId(null);
              setCurrentScreen('notes');
              Alert.alert('Готово', 'Все данные удалены');
            } catch (error) {
              console.error('Error clearing data:', error);
            }
          },
        },
      ]
    );
  };

  const createDemoData = () => {
    Alert.alert(
      'Создать демо данные?',
      'Будет создана папка "📚 Демо" с 33 заметками и множеством связей между ними',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Создать',
          onPress: () => {
            const timestamp = Date.now();

            // Создаем главную папку "Демо"
            const demoFolderId = `demo-${timestamp}`;
            const demoFolder: Folder = {
              id: demoFolderId,
              name: '📚 Демо',
              parentId: currentFolderId,
              createdAt: timestamp,
            };

            // Подпапки
            const conceptsFolder: Folder = {
              id: `concepts-${timestamp}`,
              name: 'Концепции',
              parentId: demoFolderId,
              createdAt: timestamp + 1,
            };

            const projectsFolder: Folder = {
              id: `projects-${timestamp}`,
              name: 'Проекты',
              parentId: demoFolderId,
              createdAt: timestamp + 2,
            };

            const resourcesFolder: Folder = {
              id: `resources-${timestamp}`,
              name: 'Ресурсы',
              parentId: demoFolderId,
              createdAt: timestamp + 3,
            };

            // Подподпапки
            const webDevFolder: Folder = {
              id: `webdev-${timestamp}`,
              name: 'Web разработка',
              parentId: projectsFolder.id,
              createdAt: timestamp + 4,
            };

            const mobileDevFolder: Folder = {
              id: `mobiledev-${timestamp}`,
              name: 'Mobile разработка',
              parentId: projectsFolder.id,
              createdAt: timestamp + 5,
            };

            // Создаем заметки с связями (links будут обработаны позже)
            const demoNotes: Note[] = [
              // Главная заметка в папке Демо
              {
                id: `note-welcome-${timestamp}`,
                title: 'Добро пожаловать',
                content: 'Это демонстрационная структура заметок.\n\nОсновные концепции:\n- [[React]]\n- [[TypeScript]]\n- [[GraphQL]]\n- [[Component Architecture]]\n\nПроекты:\n- [[BrainAI]]\n- [[E-commerce Platform]]\n- [[Task Manager]]\n\nПаттерны:\n- [[State Management]]\n- [[Design Patterns]]\n- [[Testing Strategies]]',
                createdAt: timestamp + 10,
                links: [],
                folderId: demoFolderId,
                color: '#3B82F6',
              },
              // Заметки в папке Концепции
              {
                id: `note-react-${timestamp}`,
                title: 'React',
                content: 'React - библиотека для создания пользовательских интерфейсов.\n\nОсновные концепции:\n- [[Component Architecture]]\n- [[React Hooks]]\n- [[Virtual DOM]]\n- [[JSX]]\n\nИспользуется в:\n- [[BrainAI]]\n- [[E-commerce Platform]]\n- [[Task Manager]]\n- [[Admin Dashboard]]\n\nСвязано с:\n- [[TypeScript]]\n- [[State Management]]\n- [[Testing Strategies]]\n- [[Webpack]]',
                createdAt: timestamp + 11,
                links: [],
                folderId: conceptsFolder.id,
                color: '#06B6D4',
              },
              {
                id: `note-typescript-${timestamp}`,
                title: 'TypeScript',
                content: 'TypeScript - типизированное расширение JavaScript.\n\nПреимущества:\n- Статическая типизация\n- Поддержка IDE\n- Раннее обнаружение ошибок\n- [[Type Safety]]\n\nИспользуется с:\n- [[React]]\n- [[Node.js]]\n- [[GraphQL]]\n- [[Express.js]]\n- [[Testing Strategies]]\n\nПроекты:\n- [[BrainAI]]\n- [[E-commerce Platform]]\n- [[API Gateway]]\n- [[Microservices]]',
                createdAt: timestamp + 12,
                links: [],
                folderId: conceptsFolder.id,
                color: '#3B82F6',
              },
              {
                id: `note-graphql-${timestamp}`,
                title: 'GraphQL',
                content: 'GraphQL - язык запросов для API.\n\nОсновные возможности:\n- Точные запросы данных\n- Единая точка входа\n- Типизация схемы\n- [[Schema Design]]\n\nИспользуется в:\n- [[E-commerce Platform]]\n- [[Admin Dashboard]]\n- [[API Gateway]]\n\nРаботает с:\n- [[TypeScript]]\n- [[Apollo Client]]\n- [[Node.js]]\n- [[Database Design]]',
                createdAt: timestamp + 13,
                links: [],
                folderId: conceptsFolder.id,
                color: '#EC4899',
              },
              {
                id: `note-state-${timestamp}`,
                title: 'State Management',
                content: 'State Management - управление состоянием приложения.\n\nПодходы:\n- [[Redux]]\n- Context API\n- MobX\n- Zustand\n\nПрименяется в:\n- [[React]]\n- [[BrainAI]]\n- [[E-commerce Platform]]\n- [[Task Manager]]\n\nСвязано с:\n- [[Component Architecture]]\n- [[React Hooks]]\n- [[Design Patterns]]',
                createdAt: timestamp + 14,
                links: [],
                folderId: conceptsFolder.id,
                color: '#8B5CF6',
              },
              {
                id: `note-redux-${timestamp}`,
                title: 'Redux',
                content: 'Redux - библиотека управления состоянием.\n\nОсновные концепции:\n- Store\n- Actions\n- Reducers\n- Middleware\n\nИспользуется с:\n- [[React]]\n- [[TypeScript]]\n- [[State Management]]\n\nПроекты:\n- [[E-commerce Platform]]\n- [[Admin Dashboard]]\n- [[Task Manager]]',
                createdAt: timestamp + 15,
                links: [],
                folderId: conceptsFolder.id,
                color: '#A855F7',
              },
              {
                id: `note-nodejs-${timestamp}`,
                title: 'Node.js',
                content: 'Node.js - серверная платформа JavaScript.\n\nПрименение:\n- Backend разработка\n- API серверы\n- [[Microservices]]\n- [[Real-time Apps]]\n\nИспользуется в:\n- [[E-commerce Platform]]\n- [[API Gateway]]\n- [[Payment Integration]]\n- [[Chat System]]\n\nРаботает с:\n- [[TypeScript]]\n- [[GraphQL]]\n- [[Express.js]]\n- [[Database Design]]',
                createdAt: timestamp + 16,
                links: [],
                folderId: conceptsFolder.id,
                color: '#22C55E',
              },
              {
                id: `note-apollo-${timestamp}`,
                title: 'Apollo Client',
                content: 'Apollo Client - клиент для работы с GraphQL.\n\nВозможности:\n- Кеширование\n- Оптимистичные обновления\n- Интеграция с [[React]]\n- [[Performance Optimization]]\n\nИспользуется с:\n- [[GraphQL]]\n- [[TypeScript]]\n- [[State Management]]\n\nПроекты:\n- [[E-commerce Platform]]\n- [[Admin Dashboard]]',
                createdAt: timestamp + 17,
                links: [],
                folderId: conceptsFolder.id,
                color: '#D946EF',
              },
              {
                id: `note-hooks-${timestamp}`,
                title: 'React Hooks',
                content: 'React Hooks - функции для работы с состоянием и эффектами.\n\nОсновные хуки:\n- useState\n- useEffect\n- useContext\n- useReducer\n- Custom Hooks\n\nСвязано с:\n- [[React]]\n- [[State Management]]\n- [[Component Architecture]]\n- [[Testing Strategies]]\n\nПрименяется в:\n- [[BrainAI]]\n- [[Task Manager]]\n- [[E-commerce Platform]]',
                createdAt: timestamp + 18,
                links: [],
                folderId: conceptsFolder.id,
                color: '#06B6D4',
              },
              {
                id: `note-components-${timestamp}`,
                title: 'Component Architecture',
                content: 'Component Architecture - проектирование компонентов.\n\nПринципы:\n- Single Responsibility\n- Композиция\n- Переиспользование\n- [[Design Patterns]]\n\nПаттерны:\n- Container/Presentational\n- Higher-Order Components\n- Render Props\n- Compound Components\n\nИспользуется в:\n- [[React]]\n- [[BrainAI]]\n- [[E-commerce Platform]]\n- [[UI Library]]',
                createdAt: timestamp + 19,
                links: [],
                folderId: conceptsFolder.id,
                color: '#3B82F6',
              },
              {
                id: `note-testing-${timestamp}`,
                title: 'Testing Strategies',
                content: 'Testing Strategies - стратегии тестирования.\n\nТипы тестов:\n- Unit Tests\n- Integration Tests\n- E2E Tests\n\nИнструменты:\n- Jest\n- React Testing Library\n- Cypress\n\nПрименяется к:\n- [[React]]\n- [[Node.js]]\n- [[TypeScript]]\n- [[GraphQL]]\n\nПроекты:\n- [[E-commerce Platform]]\n- [[BrainAI]]\n- [[API Gateway]]',
                createdAt: timestamp + 20,
                links: [],
                folderId: conceptsFolder.id,
                color: '#EAB308',
              },
              {
                id: `note-patterns-${timestamp}`,
                title: 'Design Patterns',
                content: 'Design Patterns - паттерны проектирования.\n\nОсновные паттерны:\n- Singleton\n- Factory\n- Observer\n- Strategy\n- Decorator\n\nВ [[React]]:\n- HOC\n- Render Props\n- [[Component Architecture]]\n\nИспользуется в:\n- [[State Management]]\n- [[BrainAI]]\n- [[E-commerce Platform]]\n- [[Microservices]]',
                createdAt: timestamp + 21,
                links: [],
                folderId: conceptsFolder.id,
                color: '#8B5CF6',
              },
              {
                id: `note-performance-${timestamp}`,
                title: 'Performance Optimization',
                content: 'Performance Optimization - оптимизация производительности.\n\nТехники:\n- Code Splitting\n- Lazy Loading\n- Memoization\n- [[Virtual DOM]]\n- Debouncing/Throttling\n\nИнструменты:\n- [[Webpack]]\n- Lighthouse\n- React DevTools\n\nПрименяется в:\n- [[React]]\n- [[Apollo Client]]\n- [[BrainAI]]\n- [[E-commerce Platform]]',
                createdAt: timestamp + 22,
                links: [],
                folderId: conceptsFolder.id,
                color: '#F97316',
              },
              {
                id: `note-webpack-${timestamp}`,
                title: 'Webpack',
                content: 'Webpack - сборщик модулей.\n\nВозможности:\n- Бандлинг\n- Code Splitting\n- Hot Module Replacement\n- [[Performance Optimization]]\n\nИспользуется с:\n- [[React]]\n- [[TypeScript]]\n\nПроекты:\n- [[E-commerce Platform]]\n- [[Admin Dashboard]]',
                createdAt: timestamp + 23,
                links: [],
                folderId: conceptsFolder.id,
                color: '#06B6D4',
              },
              {
                id: `note-express-${timestamp}`,
                title: 'Express.js',
                content: 'Express.js - веб-фреймворк для [[Node.js]].\n\nВозможности:\n- Роутинг\n- Middleware\n- REST API\n\nИспользуется в:\n- [[API Gateway]]\n- [[Microservices]]\n- [[Payment Integration]]\n\nРаботает с:\n- [[TypeScript]]\n- [[GraphQL]]\n- [[Database Design]]',
                createdAt: timestamp + 24,
                links: [],
                folderId: conceptsFolder.id,
                color: '#22C55E',
              },
              {
                id: `note-database-${timestamp}`,
                title: 'Database Design',
                content: 'Database Design - проектирование баз данных.\n\nТипы БД:\n- PostgreSQL\n- MongoDB\n- Redis\n\nКонцепции:\n- Нормализация\n- Индексы\n- Транзакции\n\nИспользуется в:\n- [[E-commerce Platform]]\n- [[Node.js]]\n- [[GraphQL]]\n- [[Microservices]]\n- [[API Gateway]]',
                createdAt: timestamp + 25,
                links: [],
                folderId: conceptsFolder.id,
                color: '#EC4899',
              },
              // Заметки в папке Web разработка
              {
                id: `note-brainai-${timestamp}`,
                title: 'BrainAI',
                content: 'BrainAI - приложение для создания связанных заметок.\n\nТехнологии:\n- [[React]]\n- [[TypeScript]]\n- React Native\n- [[State Management]]\n\nФункционал:\n- Граф связей\n- Папки и подпапки\n- Цветные заметки\n- [[Obsidian]]-like опыт\n\nАрхитектура:\n- [[Component Architecture]]\n- [[React Hooks]]\n- [[Design Patterns]]\n\nОптимизация:\n- [[Performance Optimization]]\n- [[Testing Strategies]]',
                createdAt: timestamp + 26,
                links: [],
                folderId: webDevFolder.id,
                color: '#EF4444',
              },
              {
                id: `note-taskmanager-${timestamp}`,
                title: 'Task Manager',
                content: 'Task Manager - система управления задачами.\n\nТехнологии:\n- [[React]]\n- [[TypeScript]]\n- [[Redux]]\n- [[React Hooks]]\n\nФункционал:\n- Канбан доски\n- Приоритеты\n- Дедлайны\n- [[Real-time Apps]]\n\nИнтеграции:\n- [[API Gateway]]\n- [[Database Design]]\n- [[Testing Strategies]]',
                createdAt: timestamp + 27,
                links: [],
                folderId: webDevFolder.id,
                color: '#EAB308',
              },
              {
                id: `note-admin-${timestamp}`,
                title: 'Admin Dashboard',
                content: 'Admin Dashboard - панель администратора.\n\nТехнологии:\n- [[React]]\n- [[TypeScript]]\n- [[Redux]]\n- [[Apollo Client]]\n- [[GraphQL]]\n\nФункционал:\n- Управление пользователями\n- Аналитика\n- [[UI Library]]\n- [[Performance Optimization]]\n\nАрхитектура:\n- [[Component Architecture]]\n- [[State Management]]\n- [[Webpack]]',
                createdAt: timestamp + 28,
                links: [],
                folderId: webDevFolder.id,
                color: '#8B5CF6',
              },
              {
                id: `note-ui-${timestamp}`,
                title: 'UI Library',
                content: 'UI Library - библиотека компонентов.\n\nКомпоненты:\n- Buttons\n- Forms\n- Modals\n- Tables\n- Charts\n\nОснова:\n- [[React]]\n- [[TypeScript]]\n- [[Component Architecture]]\n- [[Design Patterns]]\n\nИспользуется в:\n- [[Admin Dashboard]]\n- [[E-commerce Platform]]\n- [[BrainAI]]\n\nТестирование:\n- [[Testing Strategies]]',
                createdAt: timestamp + 29,
                links: [],
                folderId: webDevFolder.id,
                color: '#D946EF',
              },
              // Заметки в папке Mobile разработка
              {
                id: `note-ecommerce-${timestamp}`,
                title: 'E-commerce Platform',
                content: 'E-commerce Platform - интернет-магазин нового поколения.\n\nTech Stack:\nFrontend:\n- [[React]]\n- [[TypeScript]]\n- [[Redux]]\n- [[Apollo Client]]\n- [[UI Library]]\n\nBackend:\n- [[Node.js]]\n- [[GraphQL]]\n- [[Express.js]]\n- [[Database Design]]\n\nФункционал:\n- [[Payment Integration]]\n- [[Search Engine]]\n- [[Real-time Apps]]\n- [[Chat System]]\n\nАрхитектура:\n- [[Microservices]]\n- [[API Gateway]]\n- [[Performance Optimization]]\n- [[Testing Strategies]]',
                createdAt: timestamp + 30,
                links: [],
                folderId: mobileDevFolder.id,
                color: '#F97316',
              },
              {
                id: `note-payment-${timestamp}`,
                title: 'Payment Integration',
                content: 'Payment Integration - модуль оплаты.\n\nПоддержка:\n- Stripe\n- PayPal\n- Apple Pay\n- Google Pay\n\nТехнологии:\n- [[Node.js]]\n- [[TypeScript]]\n- [[Express.js]]\n- [[Database Design]]\n\nИспользуется в:\n- [[E-commerce Platform]]\n\nСвязано:\n- [[Microservices]]\n- [[API Gateway]]\n- [[Testing Strategies]]',
                createdAt: timestamp + 31,
                links: [],
                folderId: mobileDevFolder.id,
                color: '#10B981',
              },
              {
                id: `note-search-${timestamp}`,
                title: 'Search Engine',
                content: 'Search Engine - поисковая система.\n\nВозможности:\n- Полнотекстовый поиск\n- Фасетная фильтрация\n- Автодополнение\n- Релевантность\n\nТехнологии:\n- Elasticsearch\n- [[Node.js]]\n- [[TypeScript]]\n- [[Database Design]]\n\nИспользуется в:\n- [[E-commerce Platform]]\n\nОптимизация:\n- [[Performance Optimization]]',
                createdAt: timestamp + 32,
                links: [],
                folderId: mobileDevFolder.id,
                color: '#EAB308',
              },
              {
                id: `note-chat-${timestamp}`,
                title: 'Chat System',
                content: 'Chat System - система чата в реальном времени.\n\nТехнологии:\n- Socket.io\n- [[Node.js]]\n- [[TypeScript]]\n- [[Real-time Apps]]\n\nФункционал:\n- Личные сообщения\n- Групповые чаты\n- Уведомления\n\nИспользуется в:\n- [[E-commerce Platform]]\n\nАрхитектура:\n- [[Microservices]]\n- [[Database Design]]\n- [[Express.js]]',
                createdAt: timestamp + 33,
                links: [],
                folderId: mobileDevFolder.id,
                color: '#EC4899',
              },
              {
                id: `note-microservices-${timestamp}`,
                title: 'Microservices',
                content: 'Microservices - микросервисная архитектура.\n\nПринципы:\n- Независимость сервисов\n- Масштабируемость\n- Отказоустойчивость\n\nТехнологии:\n- [[Node.js]]\n- [[TypeScript]]\n- [[Express.js]]\n- [[Database Design]]\n\nПроекты:\n- [[E-commerce Platform]]\n- [[API Gateway]]\n- [[Payment Integration]]\n- [[Chat System]]\n\nПаттерны:\n- [[Design Patterns]]\n- [[Testing Strategies]]',
                createdAt: timestamp + 34,
                links: [],
                folderId: mobileDevFolder.id,
                color: '#3B82F6',
              },
              {
                id: `note-api-${timestamp}`,
                title: 'API Gateway',
                content: 'API Gateway - единая точка входа для API.\n\nВозможности:\n- Маршрутизация\n- Аутентификация\n- Rate Limiting\n- Кеширование\n\nТехнологии:\n- [[Node.js]]\n- [[TypeScript]]\n- [[Express.js]]\n- [[GraphQL]]\n\nИспользуется с:\n- [[Microservices]]\n- [[E-commerce Platform]]\n- [[Database Design]]\n\nОптимизация:\n- [[Performance Optimization]]\n- [[Testing Strategies]]',
                createdAt: timestamp + 35,
                links: [],
                folderId: mobileDevFolder.id,
                color: '#06B6D4',
              },
              {
                id: `note-realtime-${timestamp}`,
                title: 'Real-time Apps',
                content: 'Real-time Apps - приложения реального времени.\n\nТехнологии:\n- WebSockets\n- Socket.io\n- Server-Sent Events\n\nИспользуется в:\n- [[Chat System]]\n- [[Task Manager]]\n- [[E-commerce Platform]]\n\nОснова:\n- [[Node.js]]\n- [[TypeScript]]\n- [[Microservices]]\n\nОптимизация:\n- [[Performance Optimization]]',
                createdAt: timestamp + 36,
                links: [],
                folderId: mobileDevFolder.id,
                color: '#22C55E',
              },
              // Ресурсы и дополнительные заметки
              {
                id: `note-obsidian-${timestamp}`,
                title: 'Obsidian',
                content: 'Obsidian - вдохновение для [[BrainAI]].\n\nКлючевые идеи:\n- Связывание заметок\n- Граф знаний\n- Markdown формат\n- Локальное хранение\n\nПохожие концепции:\n- [[State Management]]\n- [[Component Architecture]]',
                createdAt: timestamp + 37,
                links: [],
                folderId: resourcesFolder.id,
                color: '#8B5CF6',
              },
              {
                id: `note-docs-${timestamp}`,
                title: 'Документация',
                content: 'Полезные ресурсы для изучения:\n\n[[React]]:\n- react.dev\n- React Patterns\n\n[[TypeScript]]:\n- typescriptlang.org\n- Type Challenges\n\n[[GraphQL]]:\n- graphql.org\n- How to GraphQL\n\n[[Node.js]]:\n- nodejs.org\n- Node Best Practices',
                createdAt: timestamp + 38,
                links: [],
                folderId: resourcesFolder.id,
                color: '#9CA3AF',
              },
              // Дополнительные концепции
              {
                id: `note-jsx-${timestamp}`,
                title: 'JSX',
                content: 'JSX - синтаксическое расширение JavaScript.\n\nИспользуется в:\n- [[React]]\n- [[Component Architecture]]\n\nСвязано с:\n- [[TypeScript]]\n- [[Webpack]]',
                createdAt: timestamp + 39,
                links: [],
                folderId: conceptsFolder.id,
                color: '#06B6D4',
              },
              {
                id: `note-vdom-${timestamp}`,
                title: 'Virtual DOM',
                content: 'Virtual DOM - виртуальное представление DOM.\n\nИспользуется в:\n- [[React]]\n\nОптимизация:\n- [[Performance Optimization]]\n\nСвязано с:\n- [[React Hooks]]\n- [[Component Architecture]]',
                createdAt: timestamp + 40,
                links: [],
                folderId: conceptsFolder.id,
                color: '#3B82F6',
              },
              {
                id: `note-schema-${timestamp}`,
                title: 'Schema Design',
                content: 'Schema Design - проектирование схем GraphQL.\n\nОсновано на:\n- [[GraphQL]]\n- [[TypeScript]]\n\nИспользуется в:\n- [[E-commerce Platform]]\n- [[API Gateway]]\n- [[Admin Dashboard]]\n\nСвязано:\n- [[Database Design]]\n- [[Node.js]]',
                createdAt: timestamp + 41,
                links: [],
                folderId: conceptsFolder.id,
                color: '#EC4899',
              },
              {
                id: `note-typesafety-${timestamp}`,
                title: 'Type Safety',
                content: 'Type Safety - безопасность типов.\n\nОбеспечивается:\n- [[TypeScript]]\n- [[GraphQL]]\n\nПрименяется в:\n- [[React]]\n- [[Node.js]]\n- [[Testing Strategies]]\n\nПреимущества:\n- Раннее обнаружение ошибок\n- Лучшая поддержка IDE\n- Рефакторинг',
                createdAt: timestamp + 42,
                links: [],
                folderId: conceptsFolder.id,
                color: '#3B82F6',
              },
            ];

            // Обновляем папки и заметки
            const newFolders = [
              ...folders,
              demoFolder,
              conceptsFolder,
              projectsFolder,
              resourcesFolder,
              webDevFolder,
              mobileDevFolder,
            ];

            saveFolders(newFolders);
            saveNotes([...notes, ...demoNotes]);

            Alert.alert('Готово!', `Создано 33 заметки с множеством связей в папке "📚 Демо".\n\nПосмотрите граф связей на вкладке "График"!`);
          },
        },
      ]
    );
  };

  const createFolder = () => {
    Alert.prompt(
      'Новая папка',
      'Введите название папки',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Создать',
          onPress: (folderName?: string) => {
            if (folderName && folderName.trim()) {
              const newFolder: Folder = {
                id: Date.now().toString(),
                name: folderName.trim(),
                parentId: currentFolderId,
                createdAt: Date.now(),
              };
              saveFolders([...folders, newFolder]);
            }
          },
        },
      ],
      'plain-text'
    );
  };

  const deleteFolder = (folderId: string) => {
    // Проверяем, есть ли в папке заметки или подпапки
    const notesInFolder = notes.filter(n => n.folderId === folderId);
    const subfolders = folders.filter(f => f.parentId === folderId);

    const hasContent = notesInFolder.length > 0 || subfolders.length > 0;

    Alert.alert(
      'Удалить папку?',
      hasContent
        ? `Папка содержит ${notesInFolder.length} заметок и ${subfolders.length} подпапок. Всё будет удалено!`
        : 'Это действие нельзя отменить',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить всё',
          style: 'destructive',
          onPress: () => {
            // Рекурсивно собираем все ID папок для удаления
            const foldersToDelete = new Set<string>();
            const collectFolders = (parentId: string) => {
              foldersToDelete.add(parentId);
              const children = folders.filter(f => f.parentId === parentId);
              children.forEach(child => collectFolders(child.id));
            };
            collectFolders(folderId);

            // Удаляем все заметки в этих папках
            const updatedNotes = notes.filter(n => !foldersToDelete.has(n.folderId || ''));
            saveNotes(updatedNotes);

            // Удаляем все папки
            const updatedFolders = folders.filter(f => !foldersToDelete.has(f.id));
            saveFolders(updatedFolders);
          },
        },
      ]
    );
  };

  const saveNotes = async (newNotes: Note[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newNotes));
      setNotes(newNotes);
    } catch (error) {
      console.error('Error saving notes:', error);
    }
  };

  const extractLinks = (text: string): string[] => {
    const linkRegex = /\[\[([^\]]+)\]\]/g;
    const links: string[] = [];
    let match;
    while ((match = linkRegex.exec(text)) !== null) {
      links.push(match[1]);
    }
    return links;
  };

  // Обработка изменения контента с автодополнением
  const handleContentChange = (text: string) => {
    setContent(text);
    checkAutocomplete(text, text.length);
  };

  // Проверка автодополнения
  const checkAutocomplete = (text: string, cursorPos: number) => {
    // Ищем открывающую скобку [[ перед курсором
    const textBeforeCursor = text.slice(0, cursorPos);
    const lastOpenBracket = textBeforeCursor.lastIndexOf('[[');

    // Проверяем, есть ли закрывающая ]] после последней [[
    if (lastOpenBracket !== -1) {
      const textAfterBracket = textBeforeCursor.slice(lastOpenBracket);
      const hasClosingBracket = textAfterBracket.includes(']]');

      if (!hasClosingBracket) {
        // Мы внутри [[ ... ]], показываем автодополнение
        const query = textBeforeCursor.slice(lastOpenBracket + 2); // +2 чтобы пропустить [[
        setAutocompleteQuery(query.toLowerCase());
        setAutocompletePosition(lastOpenBracket);
        setShowAutocomplete(true);
        return;
      }
    }

    // Иначе скрываем автодополнение
    setShowAutocomplete(false);
  };

  // Вставка выбранной заметки
  const insertNoteLink = (noteTitle: string) => {
    const beforeLink = content.slice(0, autocompletePosition + 2); // до [[ включительно
    const afterCursor = content.slice(autocompletePosition + 2 + autocompleteQuery.length); // после текущего запроса
    const newContent = beforeLink + noteTitle + ']]' + afterCursor;

    setContent(newContent);
    setShowAutocomplete(false);
    setAutocompleteQuery('');
  };

  const saveNote = () => {
    if (!title.trim()) {
      Alert.alert('Ошибка', 'Введите название заметки');
      return;
    }

    const linkTitles = extractLinks(content);
    let updatedNotes = [...notes];

    // Автоматически создаем заметки для несуществующих ссылок
    linkTitles.forEach(linkTitle => {
      const exists = updatedNotes.some(n => n.title.toLowerCase() === linkTitle.toLowerCase());
      if (!exists) {
        const newLinkedNote: Note = {
          id: `auto-${Date.now()}-${Math.random()}`,
          title: linkTitle,
          content: '',
          createdAt: Date.now(),
          links: [],
          folderId: currentFolderId, // Создаем в текущей папке
          color: '#e5e5e5', // Цвет по умолчанию для автосозданных заметок
        };
        updatedNotes = [newLinkedNote, ...updatedNotes];
      }
    });

    // Конвертируем названия в ID для связей
    const linkIds = linkTitles
      .map(linkTitle => {
        const linkedNote = updatedNotes.find(n => n.title.toLowerCase() === linkTitle.toLowerCase());
        return linkedNote ? linkedNote.id : null;
      })
      .filter(id => id !== null) as string[];

    if (editingNote) {
      updatedNotes = updatedNotes.map(n =>
        n.id === editingNote.id
          ? { ...editingNote, title, content, links: linkIds, color: selectedColor }
          : n
      );
    } else {
      const newNote: Note = {
        id: Date.now().toString(),
        title,
        content,
        createdAt: Date.now(),
        links: linkIds,
        folderId: currentFolderId, // Создаем в текущей папке
        color: selectedColor,
      };
      updatedNotes = [newNote, ...updatedNotes];
    }

    saveNotes(updatedNotes);
    setTitle('');
    setContent('');
    setSelectedColor('#e5e5e5');
    setEditingNote(null);
    setCurrentScreen('notes');
  };

  const editNote = (note: Note) => {
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setSelectedColor(note.color);
    setPreviewMode(false);
    setShowAutocomplete(false);
    setCurrentScreen('editor');
  };

  const deleteNote = (id: string) => {
    Alert.alert(
      'Удалить заметку?',
      'Это действие нельзя отменить',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            const updated = notes.filter(n => n.id !== id);
            saveNotes(updated);
          },
        },
      ]
    );
  };

  const createNewNote = () => {
    setEditingNote(null);
    setTitle('');
    setContent('');
    setSelectedColor('#e5e5e5');
    setPreviewMode(false);
    setShowAutocomplete(false);
    setCurrentScreen('editor');
  };

  const toggleSelectionMode = () => {
    setSelectionMode(!selectionMode);
    setSelectedNotes([]);
  };

  const toggleNoteSelection = (noteId: string) => {
    if (selectedNotes.includes(noteId)) {
      setSelectedNotes(selectedNotes.filter(id => id !== noteId));
    } else {
      setSelectedNotes([...selectedNotes, noteId]);
    }
  };

  const deleteSelectedNotes = () => {
    if (selectedNotes.length === 0) return;

    Alert.alert(
      'Удалить заметки?',
      `Будет удалено заметок: ${selectedNotes.length}. Это действие нельзя отменить.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            const updated = notes.filter(n => !selectedNotes.includes(n.id));
            saveNotes(updated);
            setSelectedNotes([]);
            setSelectionMode(false);
          },
        },
      ]
    );
  };

  const moveNote = (noteId: string, targetFolderId: string | null) => {
    const updated = notes.map(n =>
      n.id === noteId ? { ...n, folderId: targetFolderId } : n
    );
    saveNotes(updated);
  };

  const showFolderPicker = (noteId: string) => {
    // Создаем плоский список всех папок с путями
    const getAllFolders = (): Array<{ folder: Folder | null; path: string }> => {
      const result: Array<{ folder: Folder | null; path: string }> = [
        { folder: null, path: 'Корневая папка' }
      ];

      const buildPath = (folderId: string): string => {
        const folder = folders.find(f => f.id === folderId);
        if (!folder) return '';
        if (!folder.parentId) return folder.name;
        return buildPath(folder.parentId) + ' / ' + folder.name;
      };

      folders.forEach(folder => {
        const path = buildPath(folder.id);
        result.push({ folder, path });
      });

      return result;
    };

    const allFolders = getAllFolders();
    const currentNote = notes.find(n => n.id === noteId);

    // Создаем кнопки для каждой папки
    const buttons = allFolders.map(({ folder, path }) => ({
      text: path + (currentNote?.folderId === (folder?.id || null) ? ' (текущая)' : ''),
      onPress: () => {
        if (currentNote?.folderId !== (folder?.id || null)) {
          moveNote(noteId, folder?.id || null);
          Alert.alert('Готово', `Заметка перемещена в: ${path}`);
        }
      },
    }));

    buttons.push({ text: 'Отмена', onPress: () => {} } as any);

    Alert.alert(
      'Переместить заметку',
      'Выберите папку назначения:',
      buttons
    );
  };

  const showNoteActionMenu = (noteId: string) => {
    const note = notes.find(n => n.id === noteId);
    if (!note) return;

    Alert.alert(
      note.title,
      'Выберите действие:',
      [
        {
          text: 'Переместить',
          onPress: () => showFolderPicker(noteId),
        },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => deleteNote(noteId),
        },
        {
          text: 'Отмена',
          style: 'cancel',
        },
      ]
    );
  };

  // Фильтруем заметки по текущей папке и поисковому запросу
  const filteredNotes = notes.filter(note => {
    const matchesFolder = note.folderId === currentFolderId;
    const matchesSearch = !searchQuery ||
      note.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      note.content.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFolder && matchesSearch;
  });

  // Фильтруем папки по текущей папке
  const currentFolders = folders.filter(f => f.parentId === currentFolderId);

  // Строим breadcrumb путь
  const getBreadcrumb = (): Folder[] => {
    const path: Folder[] = [];
    let currentId = currentFolderId;
    while (currentId) {
      const folder = folders.find(f => f.id === currentId);
      if (folder) {
        path.unshift(folder);
        currentId = folder.parentId;
      } else {
        break;
      }
    }
    return path;
  };

  // ЭКРАН ЗАМЕТОК
  const renderNotesScreen = () => {
    const breadcrumb = getBreadcrumb();

    return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.headerTitle}>Заметки</Text>
          {!selectionMode && (
            <>
              <TouchableOpacity onPress={createDemoData}>
                <Text style={styles.clearButton}>📚</Text>
              </TouchableOpacity>
              {notes.length > 0 && (
                <TouchableOpacity onPress={clearAllData}>
                  <Text style={styles.clearButton}>🗑️</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
        <View style={styles.headerRight}>
          {!selectionMode ? (
            <>
              {filteredNotes.length > 0 && (
                <TouchableOpacity onPress={toggleSelectionMode}>
                  <Text style={styles.selectButton}>Выбрать</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={createFolder}>
                <Text style={styles.selectButton}>Папка</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.addButton} onPress={createNewNote}>
                <Text style={styles.addButtonText}>+</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity onPress={toggleSelectionMode}>
              <Text style={styles.cancelButton}>Отмена</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Breadcrumb навигация */}
      {breadcrumb.length > 0 && (
        <View style={styles.breadcrumb}>
          <TouchableOpacity onPress={() => setCurrentFolderId(null)}>
            <Text style={styles.breadcrumbItem}>←</Text>
          </TouchableOpacity>
          {breadcrumb.map((folder, index) => (
            <View key={folder.id} style={styles.breadcrumbSegment}>
              <Text style={styles.breadcrumbSeparator}>/</Text>
              <TouchableOpacity onPress={() => setCurrentFolderId(folder.id)}>
                <Text style={styles.breadcrumbItem}>{folder.name}</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      <TextInput
        style={styles.searchInput}
        placeholder="Поиск..."
        value={searchQuery}
        onChangeText={setSearchQuery}
      />

      <FlatList
        data={[...currentFolders.map(f => ({ ...f, type: 'folder' as const })), ...filteredNotes.map(n => ({ ...n, type: 'note' as const }))]}
        keyExtractor={item => item.id}
        renderItem={({ item }) => {
          if (item.type === 'folder') {
            const folder = item as Folder & { type: 'folder' };
            const notesCount = notes.filter(n => n.folderId === folder.id).length;
            const subfoldersCount = folders.filter(f => f.parentId === folder.id).length;

            return (
              <TouchableOpacity
                style={styles.folderItem}
                onPress={() => setCurrentFolderId(folder.id)}
                onLongPress={() => deleteFolder(folder.id)}
              >
                <Text style={styles.folderIcon}>▸</Text>
                <View style={styles.folderInfo}>
                  <Text style={styles.folderTitle}>{folder.name}</Text>
                  <Text style={styles.folderStats}>
                    {notesCount} заметок • {subfoldersCount} папок
                  </Text>
                </View>
              </TouchableOpacity>
            );
          } else {
            const note = item as Note & { type: 'note' };
            // Находим реальные связанные заметки
            const linkedNotes = note.links
              .map(linkId => notes.find(n => n.id === linkId))
              .filter(n => n !== undefined);

            const isSelected = selectedNotes.includes(note.id);

            return (
              <TouchableOpacity
                style={[styles.noteItem, isSelected && styles.noteItemSelected]}
                onPress={() => selectionMode ? toggleNoteSelection(note.id) : editNote(note)}
                onLongPress={() => !selectionMode && showNoteActionMenu(note.id)}
              >
                {selectionMode && (
                  <View style={styles.checkbox}>
                    <Text style={styles.checkboxText}>{isSelected ? '✓' : ''}</Text>
                  </View>
                )}
                <View style={[styles.colorIndicator, { backgroundColor: note.color }]} />
                <View style={styles.noteContentContainer}>
                  <Text style={styles.noteTitle}>{note.title}</Text>
                  <Text style={styles.noteContent} numberOfLines={2}>
                    {note.content}
                  </Text>
                  {linkedNotes.length > 0 && (
                    <Text style={styles.noteLinks}>
                      → {linkedNotes.map(n => n!.title).join(', ')}
                    </Text>
                  )}
                </View>
              </TouchableOpacity>
            );
          }
        }}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            {currentFolderId ? 'Папка пуста' : 'Нет заметок. Нажмите + чтобы создать!'}
          </Text>
        }
        contentContainerStyle={styles.listContent}
      />

      {/* Панель действий в режиме выбора */}
      {selectionMode && (
        <View style={styles.selectionPanel}>
          <Text style={styles.selectionCount}>
            Выбрано: {selectedNotes.length}
          </Text>
          <TouchableOpacity
            style={[styles.deleteButton, selectedNotes.length === 0 && styles.deleteButtonDisabled]}
            onPress={deleteSelectedNotes}
            disabled={selectedNotes.length === 0}
          >
            <Text style={styles.deleteButtonText}>
              Удалить ({selectedNotes.length})
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
    );
  };

  // Функция для рендеринга текста с выделенными ссылками
  const renderContentWithLinks = () => {
    if (!content) return null;

    const parts: Array<{ type: 'text' | 'link', content: string }> = [];
    let lastIndex = 0;
    const linkRegex = /\[\[([^\]]+)\]\]/g;
    let match;

    while ((match = linkRegex.exec(content)) !== null) {
      // Текст до ссылки
      if (match.index > lastIndex) {
        parts.push({ type: 'text', content: content.slice(lastIndex, match.index) });
      }
      // Сама ссылка (без скобок)
      parts.push({ type: 'link', content: match[1] });
      lastIndex = match.index + match[0].length;
    }

    // Остаток текста
    if (lastIndex < content.length) {
      parts.push({ type: 'text', content: content.slice(lastIndex) });
    }

    return (
      <Text style={styles.previewContent}>
        {parts.map((part, index) => (
          part.type === 'link' ? (
            <Text key={index} style={styles.previewLink}>{part.content}</Text>
          ) : (
            <Text key={index}>{part.content}</Text>
          )
        ))}
      </Text>
    );
  };

  // ЭКРАН РЕДАКТОРА
  const renderEditorScreen = () => {
    const currentLinks = extractLinks(content);

    // Фильтруем заметки для автодополнения
    const filteredNotesForAutocomplete = notes.filter(note => {
      // Исключаем текущую редактируемую заметку
      if (editingNote && note.id === editingNote.id) return false;
      // Фильтруем по запросу
      if (autocompleteQuery) {
        return note.title.toLowerCase().includes(autocompleteQuery);
      }
      return true;
    }).slice(0, 5); // Показываем только первые 5

    return (
      <View style={styles.screen}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setCurrentScreen('notes')}>
            <Text style={styles.backButton}>← Назад</Text>
          </TouchableOpacity>
          <View style={styles.headerRight}>
            <TouchableOpacity onPress={() => setPreviewMode(!previewMode)}>
              <Text style={styles.previewToggle}>{previewMode ? 'Редактор' : 'Просмотр'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveButton} onPress={saveNote}>
              <Text style={styles.saveButtonText}>Сохранить</Text>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView style={styles.editorScroll}>
          <TextInput
            style={styles.titleInput}
            placeholder="Название заметки"
            value={title}
            onChangeText={setTitle}
            editable={!previewMode}
          />
          {previewMode ? (
            <View style={styles.previewContainer}>
              {renderContentWithLinks()}
            </View>
          ) : (
            <View>
              <TextInput
                style={styles.contentInput}
                placeholder="Содержимое заметки...&#10;&#10;Используйте [[название]] для связей"
                value={content}
                onChangeText={handleContentChange}
                onSelectionChange={(event) => {
                  const cursor = event.nativeEvent.selection.start;
                  checkAutocomplete(content, cursor);
                }}
                multiline
              />

              {/* Автодополнение для ссылок */}
              {showAutocomplete && filteredNotesForAutocomplete.length > 0 && (
                <View style={styles.autocompleteContainer}>
                  <Text style={styles.autocompleteTitle}>Выберите заметку:</Text>
                  {filteredNotesForAutocomplete.map((note) => (
                    <TouchableOpacity
                      key={note.id}
                      style={styles.autocompleteItem}
                      onPress={() => insertNoteLink(note.title)}
                    >
                      <View style={[styles.autocompleteColorDot, { backgroundColor: note.color }]} />
                      <Text style={styles.autocompleteItemText}>{note.title}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Выбор цвета */}
          {!previewMode && (
            <View style={styles.colorPicker}>
              {availableColors.map((color) => (
                <TouchableOpacity
                  key={color}
                  style={[
                    styles.colorOption,
                    { backgroundColor: color },
                    selectedColor === color && styles.colorOptionSelected
                  ]}
                  onPress={() => setSelectedColor(color)}
                />
              ))}
            </View>
          )}

          {!previewMode && currentLinks.length > 0 && (
            <View style={styles.linksSection}>
              <Text style={styles.linksSectionTitle}>Связанные заметки ({currentLinks.length})</Text>
              {currentLinks.map((linkTitle, index) => {
                const linkedNote = notes.find(n => n.title.toLowerCase() === linkTitle.toLowerCase());
                const exists = !!linkedNote;

                return (
                  <TouchableOpacity
                    key={index}
                    style={[styles.linkItem, !exists && styles.linkItemNew]}
                    onPress={() => {
                      if (linkedNote) {
                        editNote(linkedNote);
                      } else {
                        Alert.alert(
                          'Новая заметка',
                          `Заметка "${linkTitle}" будет создана при сохранении`,
                          [{ text: 'OK' }]
                        );
                      }
                    }}
                  >
                    <Text style={styles.linkItemText}>
                      {exists ? '✓' : '+'} {linkTitle}
                    </Text>
                    {!exists && <Text style={styles.linkItemBadge}>Создать</Text>}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {!previewMode && (
            <View style={styles.hint}>
              <Text style={styles.hintText}>💡 Подсказка:</Text>
              <Text style={styles.hintText}>• Используйте [[название]] для создания связей</Text>
              <Text style={styles.hintText}>• Новые заметки создаются автоматически</Text>
              <Text style={styles.hintText}>• Нажмите на ссылку чтобы перейти к заметке</Text>
            </View>
          )}
        </ScrollView>
      </View>
    );
  };

  // ЭКРАН ГРАФА
  const renderGraphScreen = () => {
    if (notes.length === 0) {
      return (
        <View style={styles.screen}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>График связей</Text>
          </View>
          <View style={styles.emptyGraphContainer}>
            <Text style={styles.emptyText}>
              Создайте заметки и добавьте связи [[id]]
            </Text>
          </View>
        </View>
      );
    }

    return <InteractiveGraph notes={notes} onNodePress={editNote} />;
  };

  return (
    <SafeAreaView style={styles.container}>
      {currentScreen === 'notes' && renderNotesScreen()}
      {currentScreen === 'editor' && renderEditorScreen()}
      {currentScreen === 'graph' && renderGraphScreen()}

      {/* BOTTOM TABS */}
      <View style={styles.tabs}>
        <TouchableOpacity
          style={[styles.tab, currentScreen === 'notes' && styles.tabActive]}
          onPress={() => setCurrentScreen('notes')}
        >
          <Text style={[styles.tabText, currentScreen === 'notes' && styles.tabTextActive]}>
            Заметки
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, currentScreen === 'graph' && styles.tabActive]}
          onPress={() => setCurrentScreen('graph')}
        >
          <Text style={[styles.tabText, currentScreen === 'graph' && styles.tabTextActive]}>
            График
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  clearButton: {
    fontSize: 20,
    opacity: 0.6,
    marginLeft: 12,
  },
  addButton: {
    width: 36,
    height: 36,
    borderRadius: 6,
    backgroundColor: '#333',
    justifyContent: 'center',
    alignItems: 'center',
  },
  addButtonText: {
    fontSize: 20,
    color: '#fff',
    marginTop: -2,
  },
  backButton: {
    fontSize: 16,
    color: '#333',
  },
  saveButton: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: '#333',
    borderRadius: 6,
  },
  saveButtonText: {
    color: '#fff',
    fontWeight: '500',
    fontSize: 14,
  },
  searchInput: {
    margin: 16,
    padding: 12,
    backgroundColor: '#f5f5f5',
    borderRadius: 8,
    fontSize: 16,
  },
  listContent: {
    padding: 16,
  },
  noteItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    marginBottom: 8,
    backgroundColor: '#fff',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  noteTitle: {
    fontSize: 16,
    fontWeight: '500',
    marginBottom: 4,
    color: '#000',
  },
  noteContent: {
    fontSize: 13,
    color: '#666',
    marginBottom: 4,
  },
  noteLinks: {
    fontSize: 11,
    color: '#999',
    marginTop: 4,
  },
  emptyText: {
    textAlign: 'center',
    color: '#999',
    marginTop: 32,
    fontSize: 16,
  },
  editorScroll: {
    flex: 1,
    padding: 16,
  },
  titleInput: {
    fontSize: 22,
    fontWeight: '600',
    padding: 12,
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e5e5',
  },
  contentInput: {
    fontSize: 16,
    lineHeight: 24,
    padding: 12,
    minHeight: 300,
  },
  hint: {
    marginTop: 20,
    padding: 14,
    backgroundColor: '#f9f9f9',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  hintText: {
    fontSize: 13,
    color: '#666',
    marginBottom: 4,
  },
  linksSection: {
    marginTop: 20,
    padding: 14,
    backgroundColor: '#f9f9f9',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  linksSectionTitle: {
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 10,
    color: '#000',
  },
  linkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    marginBottom: 6,
    backgroundColor: '#fff',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  linkItemNew: {
    borderColor: '#ccc',
    backgroundColor: '#fafafa',
  },
  linkItemText: {
    fontSize: 14,
    color: '#333',
    fontWeight: '400',
  },
  linkItemBadge: {
    fontSize: 11,
    color: '#999',
    fontWeight: '500',
  },
  statsBox: {
    padding: 12,
    backgroundColor: '#f5f5f5',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  statsText: {
    textAlign: 'center',
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  statsHint: {
    textAlign: 'center',
    fontSize: 12,
    color: '#999',
  },
  graphContent: {
    padding: 16,
  },
  emptyGraphContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  resetButton: {
    fontSize: 16,
    color: '#007AFF',
    fontWeight: '600',
  },
  graphContainer: {
    flex: 1,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  dottedBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'column',
    justifyContent: 'space-evenly',
  },
  dottedRow: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
  },
  dot: {
    width: 2,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#ddd',
  },
  graphCanvas: {
    width: SCREEN_WIDTH * 3,
    height: SCREEN_HEIGHT * 3,
    position: 'relative',
    left: -SCREEN_WIDTH,
    top: -SCREEN_HEIGHT,
  },
  connectionLine: {
    height: 2,
    backgroundColor: '#ccc',
    opacity: 0.5,
  },
  graphNodeTitle: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
    color: '#666',
    marginBottom: 6,
    maxWidth: 120,
  },
  graphNodeCircle: {
    // width и height задаются динамически в коде
    backgroundColor: '#e5e5e5',
  },
  graphNodeCircleActive: {
    backgroundColor: '#999',
  },
  graphNodeDragging: {
    backgroundColor: '#333',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
    transform: [{ scale: 1.1 }],
  },
  tabs: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  tab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  tabActive: {
    backgroundColor: '#f0f8ff',
  },
  tabText: {
    fontSize: 14,
    color: '#666',
  },
  tabTextActive: {
    color: '#007AFF',
    fontWeight: 'bold',
  },
  zoomButtons: {
    position: 'absolute',
    right: 16,
    bottom: 80,
    flexDirection: 'column',
    gap: 12,
  },
  zoomButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },
  zoomButtonText: {
    fontSize: 28,
    color: '#fff',
    fontWeight: 'bold',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  breadcrumb: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#f5f5f5',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  breadcrumbSegment: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  breadcrumbItem: {
    fontSize: 13,
    color: '#666',
    paddingHorizontal: 4,
  },
  breadcrumbSeparator: {
    fontSize: 13,
    color: '#ccc',
    marginHorizontal: 4,
  },
  folderItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    marginBottom: 8,
    backgroundColor: '#fafafa',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  folderIcon: {
    fontSize: 20,
    marginRight: 10,
  },
  folderInfo: {
    flex: 1,
  },
  folderTitle: {
    fontSize: 16,
    fontWeight: '500',
    marginBottom: 2,
    color: '#000',
  },
  folderStats: {
    fontSize: 11,
    color: '#999',
  },
  selectButton: {
    fontSize: 14,
    color: '#666',
    marginRight: 12,
    fontWeight: '500',
  },
  cancelButton: {
    fontSize: 14,
    color: '#999',
    fontWeight: '500',
  },
  noteItemSelected: {
    backgroundColor: '#f5f5f5',
    borderColor: '#999',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#999',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  checkboxText: {
    fontSize: 16,
    color: '#333',
    fontWeight: 'bold',
  },
  noteContentContainer: {
    flex: 1,
  },
  selectionPanel: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#f5f5f5',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  selectionCount: {
    fontSize: 16,
    color: '#333',
    fontWeight: '600',
  },
  deleteButton: {
    backgroundColor: '#333',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 6,
  },
  deleteButtonDisabled: {
    backgroundColor: '#ddd',
  },
  deleteButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  colorPicker: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
    marginBottom: 8,
  },
  colorOption: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#fff',
  },
  colorOptionSelected: {
    borderColor: '#000',
    borderWidth: 3,
  },
  colorIndicator: {
    width: 4,
    height: '100%',
    borderRadius: 2,
    marginRight: 10,
  },
  previewToggle: {
    fontSize: 14,
    color: '#666',
    marginRight: 12,
    fontWeight: '500',
  },
  previewContainer: {
    padding: 12,
    minHeight: 300,
  },
  previewContent: {
    fontSize: 16,
    lineHeight: 24,
    color: '#000',
  },
  previewLink: {
    color: '#007AFF',
    fontWeight: '500',
  },
  autocompleteContainer: {
    position: 'absolute',
    top: 100,
    left: 12,
    right: 12,
    backgroundColor: '#fff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    padding: 8,
    maxHeight: 250,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    zIndex: 1000,
  },
  autocompleteTitle: {
    fontSize: 11,
    color: '#999',
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  autocompleteItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 6,
    marginBottom: 4,
    backgroundColor: '#f9f9f9',
  },
  autocompleteItemText: {
    fontSize: 14,
    color: '#333',
    flex: 1,
  },
  autocompleteColorDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 8,
  },
});
