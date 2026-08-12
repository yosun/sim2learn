import { collection, addDoc, getDocs, query, orderBy, limit } from 'firebase/firestore';
import { db } from '../firebase/config';
import { ValidatedWorldDocument } from '../document/schema';

export class WorldRepository {
  private static collectionName = 'worlds';

  static async publishWorld(world: ValidatedWorldDocument, authorName: string): Promise<string> {
    try {
      const worldsRef = collection(db, this.collectionName);
      const docRef = await addDoc(worldsRef, {
        ...world,
        publishedAt: new Date().toISOString(),
        authorName
      });
      return docRef.id;
    } catch (error) {
      console.error('Error publishing world:', error);
      throw error;
    }
  }

  static async getRecentWorlds(maxResults = 20): Promise<{ id: string, world: ValidatedWorldDocument, authorName: string, publishedAt: string }[]> {
    try {
      const worldsRef = collection(db, this.collectionName);
      const q = query(worldsRef, orderBy('publishedAt', 'desc'), limit(maxResults));
      const snapshot = await getDocs(q);
      
      return snapshot.docs.map(doc => {
        const data = doc.data();
        // Extract meta fields and keep the rest as the world document
        const { authorName, publishedAt, ...worldData } = data;
        return {
          id: doc.id,
          world: worldData as ValidatedWorldDocument,
          authorName,
          publishedAt
        };
      });
    } catch (error) {
      console.error('Error fetching recent worlds:', error);
      throw error;
    }
  }
}
