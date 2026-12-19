export const newFinding = () => ({
    location: '', comment: '', assignee: '', dueDate: null, photoUrl: null,
});

export function restoreAnswers(results) {
    return Object.fromEntries(results.map(result => [
        result.checklist_item_id,
        {
            status: result.status,
            resolvedDefectIds: result.resolvedDefectIds || [],
            findings: result.findings ?? (result.status === 'DEFECT'
                ? [{ ...newFinding(), comment: result.comment || '', photoUrl: result.photo_url }]
                : []),
        },
    ]));
}

export function remainingDefects(answer, previous) {
    return previous.filter(d => !answer?.resolvedDefectIds.includes(d.id));
}

export function selectStatus(answer, status, previous) {
    if (answer?.status === status) return answer;
    return {
        status,
        resolvedDefectIds: status === 'NOT_APPLICABLE' ? [] : answer?.resolvedDefectIds || [],
        findings: status === 'DEFECT' && !remainingDefects(answer, previous).length
            ? [newFinding()] : [],
    };
}

// Never mark a review complete while a new finding is still empty or the
// last continuing defect was resolved without reconsidering the verdict.
export function isAnswered(answer, previous = []) {
    if (!answer?.status) return false;
    if (answer.status !== 'DEFECT') return true;
    if (!answer.findings.length) return remainingDefects(answer, previous).length > 0;
    return answer.findings.every(f => f.comment?.trim() || f.location?.trim() || f.photoUrl || f.photo);
}
