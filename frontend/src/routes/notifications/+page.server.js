import { redirect, fail } from '@sveltejs/kit';
import { getNotifications, markNotificationRead, markAllNotificationsRead } from '#lib/Admin.js';
/** @type {import('./$types').PageServerLoad} */
export const load = async ({ cookies }) => {
    const token = cookies.get('token');

    if (!token) {
        throw redirect(303, '/login');
    }
    try {
        const result = await getNotifications(token);
        return {
            notifications: result.notifications,
            unreadCount: result.unreadCount,
            error: ''
        };
    } catch (error) {
        return {
            notifications: [],
            unreadCount: 0,
            error: 'Failed to load notifications.'
        };
    }
};
/** @type {import('./$types').Actions} */
export const actions = {
    read: async ({ request, cookies }) => {
        const token = cookies.get('token');

        if (!token) {
            return fail(401, { error: 'Login first.' });
        }

        const form = await request.formData();
        const notificationId = String(form.get('notificationId') ?? '');

        if (!notificationId) {
            return fail(400, { error: 'Notification ID is missing.' });
        }

        try {
            await markNotificationRead(token, notificationId);
            return { success: true };
        } catch (error) {
            return fail(400, { error: 'Failed to mark notification as read.' });
        }
    },
    readAll: async ({ cookies }) => {
        const token = cookies.get('token');

        if (!token) {
            return fail(401, { error: 'Login first.' });
        }

        try {
            await markAllNotificationsRead(token);
            return { message: 'All notifications marked as read.' };
        } catch (error) {
            return fail(400, { error: 'Failed to mark all notifications as read.' });
        }
    }
};
