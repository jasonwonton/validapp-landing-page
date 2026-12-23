export function optimisticReactionState(original, reactionType) {
    const summary = { ...original.reaction_summary };
    if (original.current_user_reaction) {
        const remaining = Math.max(0, Number(summary[original.current_user_reaction] || 0) - 1);
        if (remaining) summary[original.current_user_reaction] = remaining;
        else delete summary[original.current_user_reaction];
    }
    let count = Number(original.reaction_count || 0);
    if (reactionType) {
        summary[reactionType] = Number(summary[reactionType] || 0) + 1;
        if (!original.current_user_reaction) count += 1;
    } else if (original.current_user_reaction) count -= 1;
    return { reaction_count: Math.max(0, count), reaction_summary: summary, current_user_reaction: reactionType };
}
