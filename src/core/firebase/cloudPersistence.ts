import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  query, 
  orderBy, 
  limit 
} from 'firebase/firestore';
import { db } from './config';
import { ChatMessageItem } from '../../ui/store';
import { CanonicalWorldDocument } from '../document/schema';

const CHAT_COLLECTION = 'user_chat_histories';
const SNAPSHOT_COLLECTION = 'world_snapshots';

export async function saveChatMessageToFirestore(userId: string, message: ChatMessageItem): Promise<void> {
  try {
    const userChatRef = doc(db, CHAT_COLLECTION, userId, 'messages', message.id);
    await setDoc(userChatRef, {
      ...message,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Failed to save message to Firestore:', error);
  }
}

export async function saveSnapshotToFirestore(userId: string, snapshotId: string, document: CanonicalWorldDocument): Promise<void> {
  try {
    const snapshotRef = doc(db, SNAPSHOT_COLLECTION, snapshotId);
    await setDoc(snapshotRef, {
      id: snapshotId,
      userId,
      document: JSON.stringify(document),
      createdAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Failed to save snapshot to Firestore:', error);
  }
}

export async function loadSnapshotFromFirestore(snapshotId: string): Promise<CanonicalWorldDocument | null> {
  try {
    const snapshotRef = doc(db, SNAPSHOT_COLLECTION, snapshotId);
    const snap = await getDoc(snapshotRef);
    if (snap.exists()) {
      const data = snap.data();
      if (data.document) {
        return typeof data.document === 'string' ? JSON.parse(data.document) : data.document;
      }
    }
    return null;
  } catch (error) {
    console.error('Failed to load snapshot from Firestore:', error);
    return null;
  }
}

export async function loadUserChatHistoryFromFirestore(userId: string): Promise<ChatMessageItem[]> {
  try {
    const messagesRef = collection(db, CHAT_COLLECTION, userId, 'messages');
    const q = query(messagesRef, orderBy('timestamp', 'asc'), limit(100));
    const snapshot = await getDocs(q);

    return snapshot.docs.map(doc => doc.data() as ChatMessageItem);
  } catch (error) {
    console.error('Failed to load chat history from Firestore:', error);
    return [];
  }
}
