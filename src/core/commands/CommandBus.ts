import { WorldCommand, CommittedTransaction, WorldPatch } from "./schema";
import { v4 as uuidv4 } from "uuid";
import { logger } from '../logging/Logger';

type TransactionHandler = (transaction: CommittedTransaction, isUndo: boolean) => void;

export class CommandBus {
  private history: CommittedTransaction[] = [];
  private historyIndex: number = -1;
  private currentRevision: number = 0;
  
  private handlers = new Set<TransactionHandler>();

  public subscribe(handler: TransactionHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  public commit(command: WorldCommand, inverse: WorldCommand | WorldPatch): CommittedTransaction {
    // If we are not at the end of history (because of undos), truncate the future
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }

    const transaction: CommittedTransaction = {
      id: uuidv4(),
      command,
      inverse,
      beforeRevision: this.currentRevision,
      afterRevision: this.currentRevision + 1,
    };

    if (command.type === "module.install" && command.contribution) {
      transaction.author = { id: command.contribution.author, name: command.contribution.author };
    }

    this.history.push(transaction);
    this.historyIndex++;
    this.currentRevision++;

    logger.info('command', 'command.commit', {
      commandType: command.type,
      revision: this.currentRevision,
      transactionId: transaction.id,
    });
    logger.commandCount++;
    this.notifyHandlers(transaction, false);
    
    return transaction;
  }

  public undo(): CommittedTransaction | null {
    if (this.historyIndex < 0) return null;

    const transaction = this.history[this.historyIndex];
    this.historyIndex--;
    this.currentRevision--;

    logger.info('command', 'command.undo', {
      commandType: transaction.command.type,
      revision: this.currentRevision,
      transactionId: transaction.id,
    });
    this.notifyHandlers(transaction, true);
    
    return transaction;
  }

  public redo(): CommittedTransaction | null {
    if (this.historyIndex >= this.history.length - 1) return null;

    this.historyIndex++;
    this.currentRevision++;
    const transaction = this.history[this.historyIndex];

    logger.info('command', 'command.redo', {
      commandType: transaction.command.type,
      revision: this.currentRevision,
      transactionId: transaction.id,
    });
    this.notifyHandlers(transaction, false);
    
    return transaction;
  }

  private notifyHandlers(transaction: CommittedTransaction, isUndo: boolean) {
    for (const handler of this.handlers) {
      handler(transaction, isUndo);
    }
  }

  public getHistory(): CommittedTransaction[] {
    return [...this.history];
  }
  
  public getHistoryIndex(): number {
    return this.historyIndex;
  }
}
